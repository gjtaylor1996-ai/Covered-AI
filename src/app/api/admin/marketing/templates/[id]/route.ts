import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { buildTemplate } from "@/lib/marketing-templates";
import { sendEmail } from "@/lib/email";
import { extractLinks, isNewsletterSendingConfigured, newsletterFrom, newsletterReplyTo, renderEmail } from "@/lib/newsletter";
import { renderSubject } from "@/lib/automations";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const t = await db.emailTemplate.findUnique({
    where: { id: params.id },
    include: {
      automations: { select: { id: true, name: true, enabled: true } },
      sequenceSteps: { select: { sequence: { select: { id: true, name: true, active: true } } } },
    },
  });
  if (!t) return NextResponse.json({ error: "not_found" }, { status: 404 });
  // Automations and sequences that send this email, shown together.
  const sequences = [...new Map(t.sequenceSteps.map((s) => [s.sequence.id, s.sequence])).values()];
  return NextResponse.json({
    template: { id: t.id, name: t.name, subject: t.subject, previewText: t.previewText, blocks: t.blocks, html: t.blocks ? null : t.html, updatedAt: t.updatedAt },
    automations: [
      ...t.automations,
      ...sequences.map((s) => ({ id: s.id, name: `${s.name} (sequence)`, enabled: s.active })),
    ],
    sendingConfigured: isNewsletterSendingConfigured(),
  });
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(200),
  previewText: z.string().trim().max(200).optional().nullable(),
  blocks: z.unknown().optional(),
  html: z.string().max(500_000).optional(),
});

/** Saves the email. Automations using it send the new version from then on. */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const built = buildTemplate({ blocks: d.blocks, html: d.html, previewText: d.previewText });
  if (!built.ok) return NextResponse.json({ error: "invalid_template", problems: built.problems }, { status: 400 });
  const t = await db.emailTemplate.update({
    where: { id: params.id },
    data: {
      name: d.name, subject: d.subject, previewText: d.previewText || null,
      blocks: built.blocks ?? Prisma.DbNull, html: built.html,
    },
  }).catch(() => null);
  if (!t) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, html: t.html });
}

/** Deletes a template that no automation uses. */
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const [automations, sequenceSteps] = await Promise.all([
    db.automation.count({ where: { templateId: params.id } }),
    db.sequenceStep.count({ where: { templateId: params.id } }),
  ]);
  if (automations + sequenceSteps > 0) return NextResponse.json({ error: "in_use" }, { status: 409 });
  const t = await db.emailTemplate.delete({ where: { id: params.id } }).catch(() => null);
  if (!t) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await writeAuditLog({ adminId: auth.admin.id, action: "email_template.delete", targetType: "EmailTemplate", targetId: t.id, reason: t.name });
  return NextResponse.json({ ok: true });
}

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("test"), email: z.string().trim().email(), as: z.enum(["venue", "worker"]) }),
  z.object({ action: z.literal("to_newsletter") }),
]);

/** Send a test copy, or start a newsletter from this template. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const t = await db.emailTemplate.findUnique({ where: { id: params.id } });
  if (!t) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  if (parsed.data.action === "to_newsletter") {
    const c = await db.newsletterCampaign.create({
      data: { name: t.name, subject: t.subject, html: t.html, links: extractLinks(t.html), createdById: auth.admin.id },
    });
    await writeAuditLog({ adminId: auth.admin.id, action: "newsletter.create", targetType: "NewsletterCampaign", targetId: c.id, reason: `from template ${t.name}` });
    return NextResponse.json({ campaign: { id: c.id } });
  }

  if (!isNewsletterSendingConfigured()) return NextResponse.json({ error: "sending_not_configured" }, { status: 503 });
  const sample = parsed.data.as === "worker" ? { firstName: "Sam", venueName: null } : { firstName: null, venueName: "The Example Arms" };
  const out = renderEmail({ html: t.html, links: [] }, { ...sample, firstLine: null }, null);
  const sent = await sendEmail({
    to: [parsed.data.email],
    subject: `[TEST] ${renderSubject(t.subject, sample)}`,
    html: out.html, text: out.text, from: newsletterFrom(), replyTo: newsletterReplyTo(),
  });
  if (!sent.ok) return NextResponse.json({ error: "send_failed", detail: sent.error }, { status: 502 });
  return NextResponse.json({ ok: true });
}
