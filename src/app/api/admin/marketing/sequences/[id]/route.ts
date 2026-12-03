import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { withRealClicks } from "@/lib/click-filter";
import { contactIdsForList, enrolContacts, runSequence, sequenceStats, stopEnrollments } from "@/lib/sequences";
import { stepsSchema } from "@/lib/sequence-schemas";
import { isNewsletterSendingConfigured, remainingToday } from "@/lib/newsletter";

export const maxDuration = 60;

/** One sequence: its steps and numbers, who is in it, and who is due next. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const seq = await db.sequence.findUnique({
    where: { id: params.id },
    include: { steps: { orderBy: { position: "asc" }, include: { template: { select: { id: true, name: true, subject: true } } } } },
  });
  if (!seq) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const stats = await sequenceStats(seq.id);
  const enrollments = await db.sequenceEnrollment.findMany({
    where: { sequenceId: seq.id },
    orderBy: [{ status: "asc" }, { nextSendAt: "asc" }, { enrolledAt: "desc" }],
    take: 300,
    select: {
      id: true, status: true, stopReason: true, nextPosition: true, nextSendAt: true, enrolledAt: true, stoppedAt: true,
      contact: { select: { id: true, email: true, firstName: true, lastName: true, company: { select: { id: true, name: true } } } },
      sends: { where: { status: "sent" }, orderBy: { position: "desc" }, take: 1, select: { position: true, sentAt: true, firstOpenedAt: true, clicks: { select: { linkIndex: true, createdAt: true } } } },
    },
  });
  return NextResponse.json({
    sequence: { id: seq.id, name: seq.name, active: seq.active, allowUnchecked: seq.allowUnchecked, createdAt: seq.createdAt },
    steps: seq.steps.map((s, i) => ({ position: s.position, delayDays: s.delayDays, template: s.template, stats: stats.perStep.find((p) => p.position === s.position) ?? null, index: i })),
    stats,
    enrollments: enrollments.map((e) => ({ ...e, sends: e.sends.map(withRealClicks) })),
    templates: await db.emailTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    lists: await db.crmList.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    sending: { configured: isNewsletterSendingConfigured(), remainingToday: await remainingToday() },
  });
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  active: z.boolean().optional(),
  allowUnchecked: z.boolean().optional(),
  steps: stepsSchema.optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const seq = await db.sequence.findUnique({ where: { id: params.id }, include: { steps: true, _count: { select: { enrollments: true } } } });
  if (!seq) return NextResponse.json({ error: "not_found" }, { status: 404 });

  if (d.steps) {
    // Once people are in the sequence, steps can be edited or added to but not removed or
    // reordered, because enrolments point at a step by position.
    if (seq._count.enrollments > 0 && d.steps.length < seq.steps.length) {
      return NextResponse.json({ error: "cannot_remove_steps" }, { status: 409 });
    }
    const found = await db.emailTemplate.count({ where: { id: { in: d.steps.map((s) => s.templateId) } } });
    if (found !== new Set(d.steps.map((s) => s.templateId)).size) return NextResponse.json({ error: "template_not_found" }, { status: 400 });
    await db.$transaction([
      db.sequenceStep.deleteMany({ where: { sequenceId: seq.id } }),
      db.sequenceStep.createMany({ data: d.steps.map((s, position) => ({ sequenceId: seq.id, position, delayDays: s.delayDays, templateId: s.templateId })) }),
    ]);
  }
  await db.sequence.update({ where: { id: seq.id }, data: { name: d.name, active: d.active, allowUnchecked: d.allowUnchecked } });
  if (d.active !== undefined && d.active !== seq.active) {
    await writeAuditLog({ adminId: auth.admin.id, action: d.active ? "sequence.activate" : "sequence.pause", targetType: "Sequence", targetId: seq.id, reason: seq.name });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const s = await db.sequence.delete({ where: { id: params.id } }).catch(() => null);
  if (!s) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await writeAuditLog({ adminId: auth.admin.id, action: "sequence.delete", targetType: "Sequence", targetId: s.id, reason: s.name });
  return NextResponse.json({ ok: true });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enrol"), contactIds: z.array(z.string().uuid()).min(1).max(1000).optional(), listId: z.string().uuid().optional(), companyId: z.string().uuid().optional() }),
  z.object({ action: z.literal("stop"), enrollmentId: z.string().uuid() }),
  z.object({ action: z.literal("run") }),
]);

/** Enrol people, stop one person, or send everything that is due now. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;

  if (d.action === "stop") {
    const n = await stopEnrollments({ enrollmentId: d.enrollmentId, sequenceId: params.id }, "stopped_manual", "Stopped by an admin");
    return NextResponse.json({ stopped: n });
  }

  if (d.action === "enrol") {
    let ids = d.contactIds ?? [];
    if (d.listId) {
      const fromList = await contactIdsForList(d.listId);
      if (!fromList) return NextResponse.json({ error: "list_not_found" }, { status: 404 });
      ids = fromList;
    } else if (d.companyId) {
      ids = (await db.crmContact.findMany({ where: { companyId: d.companyId }, select: { id: true } })).map((c) => c.id);
    }
    if (ids.length === 0) return NextResponse.json({ error: "nobody_to_enrol" }, { status: 400 });
    const result = await enrolContacts(params.id, ids, auth.admin.id);
    if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.error === "not_found" ? 404 : 400 });
    await writeAuditLog({ adminId: auth.admin.id, action: "sequence.enrol", targetType: "Sequence", targetId: params.id, reason: `${result.enrolled} enrolled`, metadata: result });
    return NextResponse.json(result);
  }

  const result = await runSequence(params.id);
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.error === "not_found" ? 404 : result.error === "sending_not_configured" ? 503 : 409 });
  await writeAuditLog({ adminId: auth.admin.id, action: "sequence.run", targetType: "Sequence", targetId: params.id, reason: "run now", metadata: result });
  return NextResponse.json(result);
}
