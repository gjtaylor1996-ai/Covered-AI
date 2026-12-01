import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { firstName, hashReferenceToken } from "@/lib/references";

// Public (no login): the page a referee opens from their link. The token is
// the only credential. It's single-use and expires.

async function findOpen(token: string | null) {
  if (!token) return null;
  const ref = await db.workerReference.findUnique({
    where: { tokenHash: hashReferenceToken(token) },
    include: { worker: { select: { name: true } } },
  });
  if (!ref || ref.status !== "awaiting_referee" || ref.expiresAt < new Date()) return null;
  return ref;
}

/** What the referee is shown: just enough to recognise who's asking. */
export async function GET(request: NextRequest) {
  const ref = await findOpen(new URL(request.url).searchParams.get("token"));
  if (!ref) return NextResponse.json({ error: "invalid_or_used" }, { status: 404 });
  return NextResponse.json({
    reference: {
      refereeName: ref.refereeName,
      workerFirstName: firstName(ref.worker.name),
      businessName: ref.businessName,
      workerRoleThere: ref.workerRoleThere,
      period: ref.period,
    },
  });
}

const schema = z
  .object({
    token: z.string().min(10),
    workedTogether: z.boolean(),
    reliability: z.enum(["yes", "mostly", "no"]).optional(),
    refereeJobTitle: z.string().trim().max(80).optional().or(z.literal("")),
    note: z.string().trim().max(500).optional().or(z.literal("")),
    consent: z.literal(true),
  })
  .refine((d) => !d.workedTogether || d.reliability !== undefined);

/**
 * Records the referee's answer. Nothing changes for the worker yet: the
 * reference goes to the admin queue, and only a person's approval adds the
 * badge (Article 22: no automated decision on this).
 */
export async function POST(request: NextRequest) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;

  // Conditional update, so a link can only ever be answered once even if
  // two submissions race.
  const result = await db.workerReference.updateMany({
    where: { tokenHash: hashReferenceToken(d.token), status: "awaiting_referee", expiresAt: { gt: new Date() } },
    data: {
      status: "awaiting_review",
      workedTogether: d.workedTogether,
      reliability: d.workedTogether ? d.reliability : null,
      refereeJobTitle: d.refereeJobTitle || null,
      refereeNote: d.note || null,
      respondedAt: new Date(),
    },
  });
  if (result.count === 0) return NextResponse.json({ error: "invalid_or_used" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
