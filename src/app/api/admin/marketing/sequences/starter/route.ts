import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { buildTemplate } from "@/lib/marketing-templates";
import { STARTER_SEQUENCE } from "@/lib/sequence-starters";

/**
 * Adds the starter outreach sequence (three emails, switched off). Pressing
 * it twice does nothing the second time.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  if (await db.sequence.findFirst({ where: { name: STARTER_SEQUENCE.name }, select: { id: true } })) {
    return NextResponse.json({ created: false });
  }
  const steps: { templateId: string; delayDays: number }[] = [];
  for (const s of STARTER_SEQUENCE.steps) {
    const built = buildTemplate({ blocks: s.blocks, previewText: s.previewText });
    if (!built.ok) return NextResponse.json({ error: "invalid_template", problems: built.problems }, { status: 500 });
    const t = await db.emailTemplate.create({
      data: { name: s.name, subject: s.subject, previewText: s.previewText, blocks: built.blocks ?? undefined, html: built.html, createdById: auth.admin.id },
    });
    steps.push({ templateId: t.id, delayDays: s.delayDays });
  }
  const seq = await db.sequence.create({
    data: {
      name: STARTER_SEQUENCE.name, createdById: auth.admin.id,
      steps: { create: steps.map((s, position) => ({ position, ...s })) },
    },
  });
  await writeAuditLog({ adminId: auth.admin.id, action: "sequence.starter", targetType: "Sequence", targetId: seq.id, reason: STARTER_SEQUENCE.name });
  return NextResponse.json({ created: true, sequence: { id: seq.id } });
}
