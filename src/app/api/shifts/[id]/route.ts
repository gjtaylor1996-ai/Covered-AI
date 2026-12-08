import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { getVenueMembership, getWorkerProfile } from "@/lib/permissions";
import { expireIfPastDeadline } from "@/lib/shift-expiry";
import { workerAgeGroup } from "@/lib/young-workers";

export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  let shift = await db.shift.findUnique({ where: { id: params.id } });
  if (!shift) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  shift = await expireIfPastDeadline(shift);

  if (session.role === "venue_admin") {
    const membership = await getVenueMembership(session.userId);
    if (!membership || membership.venueId !== shift.venueId) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
  } else {
    const worker = await getWorkerProfile(session.userId);
    if (!worker || shift.workerId !== worker.id) {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
  }

  const full = await db.shift.findUnique({
    where: { id: shift.id },
    include: {
      venue: { select: { id: true, name: true } },
      worker: { select: { id: true, name: true, rightToWorkDob: true } },
      payment: true,
      venueFeedback: {
        select: { id: true, paidOnTime: true, breaksGiven: true, matchedDescription: true, comment: true },
      },
    },
  });

  // Dispute has no direct FK to VenueFeedback (polymorphic via
  // targetType/targetId) — same pattern as GET /api/shifts.
  const dispute = full?.venueFeedback
    ? await db.dispute.findFirst({
        where: { targetType: "venue_feedback", targetId: full.venueFeedback.id },
        select: { status: true, checkType: true, evidence: true },
      })
    : null;

  // The date of birth stays on the server: only "16 or 17 on the day" goes out.
  const assigned = full?.worker
    ? {
        id: full.worker.id,
        name: full.worker.name,
        under18: workerAgeGroup(full.worker.rightToWorkDob, full.date) === "young",
      }
    : null;

  const shiftWithDispute = full && {
    ...full,
    worker: assigned,
    venueFeedback: full.venueFeedback ? { ...full.venueFeedback, dispute } : null,
  };

  return NextResponse.json({ shift: shiftWithDispute });
}
