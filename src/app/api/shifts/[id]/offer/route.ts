import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { canPostShifts, getVenueMembership } from "@/lib/permissions";
import { expireIfPastDeadline } from "@/lib/shift-expiry";
import { isWorkerDoubleBooked } from "@/lib/shift-time";
import { computeShiftAmounts } from "@/lib/payments";
import { getBusinessRules } from "@/config/business-rules";
import { sendPushToWorker } from "@/lib/push";
import { isFullyVerified } from "@/lib/verification";
import { ageAllowsWork, checkAssignment } from "@/lib/young-workers";
import { travelCheck } from "@/lib/travel";
import { WORKER_ROLE_LABELS } from "@/lib/types";

const offerSchema = z.object({
  workerId: z.string().uuid(),
  // Required when the worker will be 16 or 17 on the day of the shift.
  under18Confirmed: z.boolean().optional(),
});

const RESPOND_WINDOW_HOURS = 2;

export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "venue_admin") {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const membership = await getVenueMembership(session.userId);
  if (!membership || !canPostShifts(membership.role)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const parsed = offerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }

  let shift = await db.shift.findUnique({ where: { id: params.id } });
  if (!shift || shift.venueId !== membership.venueId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  shift = await expireIfPastDeadline(shift);
  if (shift.status !== "open") {
    return NextResponse.json(
      { error: "shift_not_open", status: shift.status },
      { status: 409 }
    );
  }

  const worker = await db.workerProfile.findUnique({
    where: { id: parsed.data.workerId },
  });
  if (!worker) {
    return NextResponse.json({ error: "worker_not_found" }, { status: 404 });
  }

  // Search already hides unverified workers; this stops an offer reaching
  // one by id (spec §8.6).
  if (!isFullyVerified(worker) || !ageAllowsWork(worker.rightToWorkDob)) {
    return NextResponse.json({ error: "worker_not_verified" }, { status: 422 });
  }

  // The worker's own travel range, enforced here as well as in search.
  const travel = await travelCheck({ ...membership.venue }, { ...worker });
  if (travel.outOfRange) {
    return NextResponse.json({ error: "outside_worker_travel_range" }, { status: 422 });
  }

  // Double-booking guard, spec §8.7: reject an offer that overlaps a
  // shift this worker has already accepted/confirmed elsewhere. This is
  // the application-level check only — spec also calls for a
  // database-level exclusion constraint as a backstop against a race
  // between two concurrent offers; that needs a raw-SQL migration
  // (btree_gist EXCLUDE) not yet added here.
  if (await isWorkerDoubleBooked(worker.id, shift)) {
    return NextResponse.json({ error: "worker_double_booked" }, { status: 409 });
  }

  // Limits for 16 and 17 year olds, and the venue's confirmation.
  const age = await checkAssignment(worker, shift.role, shift, "offer", shift.id);
  if (!age.ok) {
    return NextResponse.json({ error: age.error, message: age.message }, { status: 422 });
  }
  if (age.young && parsed.data.under18Confirmed !== true) {
    return NextResponse.json({ error: "under18_confirmation_required" }, { status: 422 });
  }

  // Cold-start safety net: an unproven worker can't be offered a shift
  // worth more than the configured cap, protecting the venue's exposure
  // to a new worker's first few shifts. See business-rules.ts.
  const rules = getBusinessRules();
  if (worker.shiftsCompleted < rules.minShiftsForScore) {
    const { workerAmountCents } = computeShiftAmounts(shift);
    if (workerAmountCents > rules.newWorkerMaxShiftValueCents) {
      return NextResponse.json(
        {
          error: "exceeds_new_worker_cap",
          shiftValueCents: workerAmountCents,
          maxShiftValueCents: rules.newWorkerMaxShiftValueCents,
        },
        { status: 422 }
      );
    }
  }

  const respondBy = new Date(Date.now() + RESPOND_WINDOW_HOURS * 60 * 60 * 1000);
  const updated = await db.shift.update({
    where: { id: shift.id },
    data: {
      workerId: worker.id,
      status: "offered",
      offeredAt: new Date(),
      respondBy,
      distanceAtMatchMi: travel.distanceMi,
      under18ConfirmedAt: age.young ? new Date() : null,
      under18ConfirmedById: age.young ? session.userId : null,
    },
  });

  // Best-effort: the worker still has the offer waiting for them in the
  // app either way, and a missing VAPID config (push not set up yet)
  // shouldn't turn into a 500 on the offer itself.
  sendPushToWorker(worker.id, {
    title: "New shift offer",
    body: `${WORKER_ROLE_LABELS[shift.role]} · £${shift.hourlyRate}/hr · respond within ${RESPOND_WINDOW_HOURS}h`,
    url: "/worker/shifts",
  }).catch(() => {});

  return NextResponse.json({ shift: updated });
}
