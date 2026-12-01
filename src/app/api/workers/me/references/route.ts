import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { getWorkerProfile } from "@/lib/permissions";
import { isEmailConfigured, sendEmail } from "@/lib/email";
import { getSiteUrl } from "@/lib/site-url";
import {
  MAX_OPEN_REFERENCES,
  MAX_REFERENCES_PER_WORKER,
  REFERENCE_LINK_TTL_DAYS,
  buildReferenceEmail,
  newReferenceToken,
} from "@/lib/references";

/**
 * What a worker sees about their own references: who they asked and where
 * each one is up to. Never the referee's answer or note: the worker can
 * see whether a reference was approved, not what was said.
 */
function forWorker(r: {
  id: string;
  status: string;
  refereeName: string;
  businessName: string;
  workerRoleThere: string;
  period: string;
  deliveredBy: string;
  expiresAt: Date;
  createdAt: Date;
}) {
  const expired = r.status === "awaiting_referee" && r.expiresAt < new Date();
  return {
    id: r.id,
    status: expired ? "expired" : r.status,
    refereeName: r.refereeName,
    businessName: r.businessName,
    workerRoleThere: r.workerRoleThere,
    period: r.period,
    deliveredBy: r.deliveredBy,
    createdAt: r.createdAt,
  };
}

async function requireWorker(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "worker") return null;
  const worker = await getWorkerProfile(session.userId);
  if (!worker) return null;
  const user = await db.user.findUnique({ where: { id: session.userId }, select: { email: true } });
  return { worker, email: user?.email ?? "" };
}

export async function GET(request: NextRequest) {
  const auth = await requireWorker(request);
  if (!auth) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const refs = await db.workerReference.findMany({
    where: { workerId: auth.worker.id, status: { not: "withdrawn" } },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ references: refs.map(forWorker) });
}

const createSchema = z
  .object({
    refereeName: z.string().trim().min(2).max(80),
    refereeEmail: z.string().trim().email().max(200).optional().or(z.literal("")),
    refereePhone: z.string().trim().max(30).optional().or(z.literal("")),
    businessName: z.string().trim().min(2).max(120),
    workerRoleThere: z.string().trim().min(2).max(80),
    period: z.string().trim().min(2).max(60),
  })
  .refine((d) => Boolean(d.refereeEmail) || Boolean(d.refereePhone), { message: "contact_required" });

/**
 * Asks a past manager for a reference. If email is set up and an address was
 * given, Covered emails the referee directly. Otherwise the link is returned
 * once, for the worker to pass on, and the reference is marked "link" so the
 * reviewing admin knows to phone the business before approving it.
 */
export async function POST(request: NextRequest) {
  const auth = await requireWorker(request);
  if (!auth) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const contactMissing = parsed.error.issues.some((i) => i.message === "contact_required");
    return NextResponse.json({ error: contactMissing ? "contact_required" : "invalid_request" }, { status: 400 });
  }
  const d = parsed.data;
  const refereeEmail = d.refereeEmail ? d.refereeEmail.toLowerCase() : null;
  if (refereeEmail && refereeEmail === auth.email.toLowerCase()) {
    return NextResponse.json({ error: "own_email" }, { status: 400 });
  }

  const [open, total] = await Promise.all([
    db.workerReference.count({
      where: {
        workerId: auth.worker.id,
        OR: [{ status: "awaiting_review" }, { status: "awaiting_referee", expiresAt: { gt: new Date() } }],
      },
    }),
    db.workerReference.count({ where: { workerId: auth.worker.id } }),
  ]);
  if (open >= MAX_OPEN_REFERENCES) return NextResponse.json({ error: "too_many_open" }, { status: 429 });
  if (total >= MAX_REFERENCES_PER_WORKER) return NextResponse.json({ error: "limit_reached" }, { status: 429 });

  const canEmail = Boolean(refereeEmail) && isEmailConfigured() && Boolean(process.env.EMAIL_FROM);
  const { token, tokenHash } = newReferenceToken();
  const link = `${getSiteUrl()}/give-reference?token=${token}`;

  const ref = await db.workerReference.create({
    data: {
      workerId: auth.worker.id,
      refereeName: d.refereeName,
      refereeEmail,
      refereePhone: d.refereePhone || null,
      businessName: d.businessName,
      workerRoleThere: d.workerRoleThere,
      period: d.period,
      deliveredBy: canEmail ? "email" : "link",
      tokenHash,
      expiresAt: new Date(Date.now() + REFERENCE_LINK_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });

  if (canEmail) {
    const sent = await sendEmail({
      to: [refereeEmail!],
      ...buildReferenceEmail({ link, refereeName: d.refereeName, workerName: auth.worker.name, businessName: d.businessName }),
    });
    if (!sent.ok) {
      // Fall back to letting the worker pass the link on, and record that.
      await db.workerReference.update({ where: { id: ref.id }, data: { deliveredBy: "link" } });
      return NextResponse.json({ reference: forWorker({ ...ref, deliveredBy: "link" }), link });
    }
    return NextResponse.json({ reference: forWorker(ref) });
  }
  return NextResponse.json({ reference: forWorker(ref), link });
}
