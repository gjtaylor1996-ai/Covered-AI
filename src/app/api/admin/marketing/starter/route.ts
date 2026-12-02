import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { buildTemplate } from "@/lib/marketing-templates";
import { starterSet } from "@/lib/marketing-starters";

/**
 * Adds the starter emails and automations (all switched off). Skips any
 * trigger that already has an automation, so pressing it twice is harmless.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const existing = new Set((await db.automation.findMany({ select: { trigger: true } })).map((a) => a.trigger));
  let created = 0;
  for (const s of starterSet()) {
    if (existing.has(s.trigger)) continue;
    const built = buildTemplate({ blocks: s.blocks, previewText: s.previewText });
    if (!built.ok) continue;
    const t = await db.emailTemplate.create({
      data: { name: s.name, subject: s.subject, previewText: s.previewText, blocks: built.blocks ?? undefined, html: built.html, createdById: auth.admin.id },
    });
    await db.automation.create({
      data: { name: s.name, trigger: s.trigger, delayDays: s.delayDays, templateId: t.id, createdById: auth.admin.id },
    });
    created += 1;
  }
  await writeAuditLog({ adminId: auth.admin.id, action: "automation.starter_set", targetType: "Automation", targetId: "starter", reason: `${created} created` });
  return NextResponse.json({ created });
}
