import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { withRealClicks } from "@/lib/click-filter";
import { automationStats, pendingCandidates, runAutomation, TRIGGERS } from "@/lib/automations";
import { isNewsletterSendingConfigured, remainingToday } from "@/lib/newsletter";

export const maxDuration = 60;

/** One automation: settings, numbers, who would get it next, and recent sends. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const a = await db.automation.findUnique({ where: { id: params.id }, include: { template: { select: { id: true, name: true, subject: true } } } });
  if (!a) return NextResponse.json({ error: "not_found" }, { status: 404 });
  // Preview: for a switched-off automation, who would qualify if it were switched on now.
  const upcoming = await pendingCandidates(a.enabled ? a : { ...a, enabledAt: new Date() });
  const sends = await db.automationSend.findMany({
    where: { automationId: a.id },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: { id: true, email: true, status: true, error: true, sentAt: true, firstOpenedAt: true, unsubscribedAt: true, clicks: { select: { linkIndex: true, createdAt: true } } },
  });
  const templates = await db.emailTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return NextResponse.json({
    automation: {
      id: a.id, name: a.name, trigger: a.trigger, delayDays: a.delayDays, enabled: a.enabled,
      enabledAt: a.enabledAt, lastRunAt: a.lastRunAt, template: a.template,
    },
    trigger: TRIGGERS[a.trigger],
    stats: await automationStats(a.id),
    upcoming: { count: upcoming.length, sample: upcoming.slice(0, 10).map((c) => c.venueName ?? c.firstName ?? c.email) },
    sends: sends.map(withRealClicks),
    templates,
    sending: { configured: isNewsletterSendingConfigured(), remainingToday: await remainingToday() },
  });
}

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  delayDays: z.number().int().min(0).max(365).optional(),
  templateId: z.string().uuid().optional(),
  enabled: z.boolean().optional(),
});

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const a = await db.automation.findUnique({ where: { id: params.id } });
  if (!a) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const d = parsed.data;
  if (d.templateId && !(await db.emailTemplate.findUnique({ where: { id: d.templateId }, select: { id: true } }))) {
    return NextResponse.json({ error: "template_not_found" }, { status: 400 });
  }
  const switchingOn = d.enabled === true && !a.enabled;
  const updated = await db.automation.update({
    where: { id: a.id },
    data: { ...d, ...(switchingOn ? { enabledAt: new Date() } : {}) },
  });
  if (d.enabled !== undefined && d.enabled !== a.enabled) {
    await writeAuditLog({
      adminId: auth.admin.id, action: d.enabled ? "automation.enable" : "automation.disable",
      targetType: "Automation", targetId: a.id, reason: a.name,
    });
  }
  return NextResponse.json({ automation: { id: updated.id, enabled: updated.enabled } });
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const a = await db.automation.delete({ where: { id: params.id } }).catch(() => null);
  if (!a) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await writeAuditLog({ adminId: auth.admin.id, action: "automation.delete", targetType: "Automation", targetId: a.id, reason: a.name });
  return NextResponse.json({ ok: true });
}

const actionSchema = z.object({ action: z.enum(["run", "retry_failed"]) });

/** "Run now" (instead of waiting for the daily run), or give failed sends another go. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  if (parsed.data.action === "retry_failed") {
    // Deleting a failed row lets that person qualify again on the next run.
    const r = await db.automationSend.deleteMany({ where: { automationId: params.id, status: "failed" } });
    return NextResponse.json({ cleared: r.count });
  }
  const result = await runAutomation(params.id);
  if ("error" in result && result.error && !("sent" in result)) {
    const status = result.error === "not_found" ? 404 : result.error === "sending_not_configured" ? 503 : 409;
    return NextResponse.json({ error: result.error }, { status });
  }
  await writeAuditLog({ adminId: auth.admin.id, action: "automation.run", targetType: "Automation", targetId: params.id, reason: "run now", metadata: result });
  return NextResponse.json(result);
}
