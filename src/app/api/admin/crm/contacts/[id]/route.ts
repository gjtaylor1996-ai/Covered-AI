import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { buildTimeline, suppressedSet } from "@/lib/crm";
import { suppress } from "@/lib/newsletter";
import { stopEnrollments } from "@/lib/sequences";
import { dueFromString, londonToday } from "@/lib/crm-tasks";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const c = await db.crmContact.findUnique({ where: { id: params.id }, include: { company: { select: { id: true, name: true, stage: true, legalForm: true } } } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const suppressed = await suppressedSet([c.email]);
  const [enrollments, sequences] = await Promise.all([
    db.sequenceEnrollment.findMany({
      where: { contactId: c.id }, orderBy: { enrolledAt: "desc" },
      select: { id: true, status: true, stopReason: true, nextPosition: true, nextSendAt: true, sequence: { select: { id: true, name: true, _count: { select: { steps: true } } } } },
    }),
    db.sequence.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } }),
  ]);
  return NextResponse.json({
    enrollments: enrollments.map(({ sequence, ...e }) => ({ ...e, sequence: { id: sequence.id, name: sequence.name }, totalSteps: sequence._count.steps })),
    sequences,
    contact: {
      id: c.id, email: c.email, firstName: c.firstName, lastName: c.lastName, phone: c.phone, jobTitle: c.jobTitle,
      repliedAt: c.repliedAt, company: c.company, emailStatus: suppressed.get(c.email) ?? "ok",
    },
    timeline: await buildTimeline({ contactId: c.id }, [c.email]),
  });
}

const optional = (max: number) => z.string().trim().max(max).nullable().optional();
const patchSchema = z.object({
  firstName: optional(80), lastName: optional(80), phone: optional(40), jobTitle: optional(100),
  companyId: z.string().uuid().nullable().optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const data = Object.fromEntries(Object.entries(parsed.data).map(([k, v]) => [k, v === "" ? null : v]));
  const c = await db.crmContact.update({ where: { id: params.id }, data }).catch(() => null);
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const c = await db.crmContact.delete({ where: { id: params.id } }).catch(() => null);
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await writeAuditLog({ adminId: auth.admin.id, action: "crm.contact_delete", targetType: "CrmContact", targetId: params.id, reason: c.email });
  return NextResponse.json({ ok: true });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("note"), note: z.string().trim().min(1).max(4000) }),
  // They replied (about anything): recorded by hand, since replies land in the info@ inbox.
  z.object({ action: z.literal("replied"), note: z.string().trim().max(2000).optional() }),
  // They asked us to stop: they're added to the do-not-email list for good.
  z.object({ action: z.literal("do_not_email"), note: z.string().trim().max(2000).optional() }),
]);

/** Notes and the by-hand reply actions. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const c = await db.crmContact.findUnique({ where: { id: params.id }, select: { id: true, email: true, companyId: true } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const d = parsed.data;

  if (d.action === "note") {
    await db.crmActivity.create({ data: { contactId: c.id, companyId: c.companyId, type: "note", body: d.note, createdById: auth.admin.id } });
  } else if (d.action === "replied") {
    await db.crmContact.update({ where: { id: c.id }, data: { repliedAt: new Date() } });
    await db.crmActivity.create({ data: { contactId: c.id, companyId: c.companyId, type: "replied", body: d.note || null, createdById: auth.admin.id } });
    await stopEnrollments({ contactId: c.id }, "replied", "Replied");
    // Someone replied: make sure it gets answered.
    const who = await db.crmContact.findUnique({ where: { id: c.id }, select: { firstName: true, lastName: true, email: true } });
    await db.crmTask.create({
      data: {
        title: "Reply to " + ([who?.firstName, who?.lastName].filter(Boolean).join(" ") || who?.email || "them"),
        kind: "email", dueAt: dueFromString(londonToday()), contactId: c.id, companyId: c.companyId,
        notes: d.note || null,
      },
    });
  } else {
    await suppress(c.email, "manual");
    await db.newsletterRecipient.updateMany({ where: { email: c.email, status: "queued" }, data: { status: "suppressed" } });
    await db.crmContact.update({ where: { id: c.id }, data: { repliedAt: new Date() } });
    await stopEnrollments({ contactId: c.id }, "replied", "Asked us to stop");
    await db.crmActivity.create({ data: { contactId: c.id, companyId: c.companyId, type: "do_not_email", body: d.note || "Asked us to stop", createdById: auth.admin.id } });
    await writeAuditLog({ adminId: auth.admin.id, action: "crm.do_not_email", targetType: "CrmContact", targetId: c.id, reason: c.email });
  }
  return NextResponse.json({ ok: true });
}
