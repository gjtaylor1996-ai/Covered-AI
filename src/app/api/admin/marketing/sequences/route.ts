import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { sequenceStats } from "@/lib/sequences";
import { stepsSchema } from "@/lib/sequence-schemas";
import { isNewsletterSendingConfigured, remainingToday } from "@/lib/newsletter";

/** All sequences with their numbers. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const sequences = await db.sequence.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { steps: true } } },
  });
  const rows = await Promise.all(
    sequences.map(async (s) => ({
      id: s.id, name: s.name, active: s.active, allowUnchecked: s.allowUnchecked, steps: s._count.steps, stats: await sequenceStats(s.id),
    }))
  );
  return NextResponse.json({
    sequences: rows,
    templates: await db.emailTemplate.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, subject: true } }),
    sending: { configured: isNewsletterSendingConfigured(), remainingToday: await remainingToday() },
  });
}

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  allowUnchecked: z.boolean().optional(),
  steps: stepsSchema,
});

/** Creates a sequence, switched off. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const found = await db.emailTemplate.count({ where: { id: { in: d.steps.map((s) => s.templateId) } } });
  if (found !== new Set(d.steps.map((s) => s.templateId)).size) return NextResponse.json({ error: "template_not_found" }, { status: 400 });
  const seq = await db.sequence.create({
    data: {
      name: d.name, allowUnchecked: d.allowUnchecked ?? false, createdById: auth.admin.id,
      steps: { create: d.steps.map((s, position) => ({ position, delayDays: s.delayDays, templateId: s.templateId })) },
    },
  });
  await writeAuditLog({ adminId: auth.admin.id, action: "sequence.create", targetType: "Sequence", targetId: seq.id, reason: d.name });
  return NextResponse.json({ sequence: { id: seq.id } }, { status: 201 });
}
