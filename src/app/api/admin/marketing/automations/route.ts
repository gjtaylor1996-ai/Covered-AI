import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { AutomationTrigger } from "@prisma/client";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { automationStats, TRIGGERS } from "@/lib/automations";

/** All automations with their numbers, plus the trigger list for the form. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const automations = await db.automation.findMany({
    orderBy: { createdAt: "asc" },
    include: { template: { select: { id: true, name: true } } },
  });
  const rows = await Promise.all(
    automations.map(async (a) => ({
      id: a.id, name: a.name, trigger: a.trigger, delayDays: a.delayDays, enabled: a.enabled,
      lastRunAt: a.lastRunAt, template: a.template, stats: await automationStats(a.id),
    }))
  );
  const templates = await db.emailTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } });
  return NextResponse.json({ automations: rows, triggers: TRIGGERS, templates });
}

const TRIGGER_KEYS = Object.keys(TRIGGERS) as [AutomationTrigger, ...AutomationTrigger[]];
const schema = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: z.enum(TRIGGER_KEYS),
  delayDays: z.number().int().min(0).max(365),
  templateId: z.string().uuid(),
});

/** Creates an automation, switched off. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const template = await db.emailTemplate.findUnique({ where: { id: parsed.data.templateId }, select: { id: true } });
  if (!template) return NextResponse.json({ error: "template_not_found" }, { status: 400 });
  const a = await db.automation.create({ data: { ...parsed.data, createdById: auth.admin.id } });
  await writeAuditLog({ adminId: auth.admin.id, action: "automation.create", targetType: "Automation", targetId: a.id, reason: a.name });
  return NextResponse.json({ automation: { id: a.id } }, { status: 201 });
}
