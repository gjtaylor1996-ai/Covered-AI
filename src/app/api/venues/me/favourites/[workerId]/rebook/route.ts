import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { canPostShifts, getVenueMembership } from "@/lib/permissions";
import { isWorkerDoubleBooked } from "@/lib/shift-time";
import { sendPushToWorker } from "@/lib/push";
import { isFullyVerified } from "@/lib/verification";
import { ageAllowsWork, checkAssignment } from "@/lib/young-workers";
import { computeShiftAmounts } from "@/lib/payments";
import { getBusinessRules } from "@/config/business-rules";
import { travelCheck } from "@/lib/travel";
import { WORKER_ROLE_LABELS } from "@/lib/types";

const schema = z.object({
  date: z.string(), // "YYYY-MM-DD"
  startTime: z.string().default("18:00"),
  endTime: z.string().default("23:00"),
  // Required when the worker will be 16 or 17 on the day of the shift.
  under18Confirmed: z.boolean().optional(),
});

/**
 * "Book, rebook, and confirm — one tap to rebook someone reliable"
 * (covered-landing.html). Not a separate spec §4 endpoint — it's the
 * favourites feature plus shift-creation plus offer, chained into one
 * request so the prototype's "one tap" claim is actually true rather
 * than three separate screens. Uses the worker's own rate and role
 * rather than asking the venue to re-enter them.
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workerId: string } }
) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "venue_admin") {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const membership = await getVenueMembership(session.userId);
  if (!membership || !canPostShifts(membership.role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  const isFavourite = await db.favourite.findUnique({
    where: { venueId_workerId: { venueId: membership.venueId, workerId: params.workerId } },
  });
  const worker = await db.workerProfile.findUnique({ where: { id: params.workerId } });
  if (!isFavourite || !worker) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  if (!isFullyVerified(worker) || !ageAllowsWork(worker.rightToWorkDob)) {
    return NextResponse.json({ error: "worker_not_verified" }, { status: 422 });
  }

  const travel = await travelCheck({ ...membership.venue }, { ...worker });
  if (travel.outOfRange) {
    return NextResponse.json({ error: "outside_worker_travel_range" }, { status: 422 });
  }

  const { date, startTime, endTime } = parsed.data;
  const draft = { date: new Date(date), startTime, endTime };

  if (await isWorkerDoubleBooked(worker.id, draft)) {
    return NextResponse.json({ error: "worker_double_booked" }, { status: 409 });
  }

  const age = await checkAssignment(worker, worker.primaryRole, draft, "offer");
  if (!age.ok) {
    return NextResponse.json({ error: age.error, message: age.message }, { status: 422 });
  }
  if (age.young && parsed.data.under18Confirmed !== true) {
    return NextResponse.json({ error: "under18_confirmation_required" }, { status: 422 });
  }

  const rules = getBusinessRules();
  if (worker.shiftsCompleted < rules.minShiftsForScore) {
    const proposed = { ...draft, hourlyRate: worker.hourlyRate };
    const { workerAmountCents } = computeShiftAmounts(proposed);
    if (workerAmountCents > rules.newWorkerMaxShiftValueCents) {
      return NextResponse.json(
        { error: "exceeds_new_worker_cap", maxShiftValueCents: rules.newWorkerMaxShiftValueCents },
        { status: 422 }
      );
    }
  }

  const shift = await db.shift.create({
    data: {
      venueId: membership.venueId,
      workerId: worker.id,
      role: worker.primaryRole,
      date: draft.date,
      startTime,
      endTime,
      hourlyRate: worker.hourlyRate,
      status: "offered",
      distanceAtMatchMi: travel.distanceMi,
      under18ConfirmedAt: age.young ? new Date() : null,
      under18ConfirmedById: age.young ? session.userId : null,
      offeredAt: new Date(),
      respondBy: new Date(Date.now() + 2 * 60 * 60 * 1000),
    },
  });

  sendPushToWorker(worker.id, {
    title: "New shift offer",
    body: `${WORKER_ROLE_LABELS[worker.primaryRole]} · £${worker.hourlyRate}/hr · respond within 2h`,
    url: "/worker/shifts",
  }).catch(() => {});

  return NextResponse.json({ shift }, { status: 201 });
}
