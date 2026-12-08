import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { computeReliabilityScore } from "@/lib/scoring";
import { isUnder18 } from "@/lib/young-workers";

/**
 * Public-facing profile as venues see it — spec §4 and §7 data
 * minimisation: score, tier, and a plain-language summary only. Never
 * the raw shift log, never which other venues this worker has worked
 * for. Enforced here at the API layer, not left to the frontend.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }

  const worker = await db.workerProfile.findUnique({
    where: { id: params.id },
    select: {
      id: true,
      name: true,
      primaryRole: true,
      yearsExperience: true,
      hourlyRate: true,
      rightToWorkDob: true,
      cv: { select: { id: true } },
      references: { where: { status: "approved" }, select: { id: true }, take: 1 },
    },
  });
  if (!worker) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const breakdown = await computeReliabilityScore(worker.id);
  const { cv, references, rightToWorkDob, ...rest } = worker;
  const under18 = isUnder18(rightToWorkDob);

  return NextResponse.json({
    worker: {
      ...rest,
      hasCv: !under18 && cv !== null,
      // Only venues are told someone is 16 or 17.
      ...(session.role === "venue_admin" ? { under18 } : {}),
      isReferenced: references.length > 0,
      reliabilityScore: breakdown.reliabilityScore,
      reliabilityTier: breakdown.reliabilityTier,
      summary: breakdown.plainLanguageSummary,
    },
  });
}
