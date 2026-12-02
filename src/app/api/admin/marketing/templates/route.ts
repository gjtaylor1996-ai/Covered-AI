import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { buildTemplate } from "@/lib/marketing-templates";
import { STARTER_BLOCKS } from "@/lib/email-builder";

/** The template library. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const templates = await db.emailTemplate.findMany({
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, subject: true, blocks: true, updatedAt: true, _count: { select: { automations: true, sequenceSteps: true } } },
  });
  return NextResponse.json({
    templates: templates.map((t) => ({
      id: t.id, name: t.name, subject: t.subject, updatedAt: t.updatedAt,
      kind: t.blocks ? "builder" : "html", usedBy: t._count.automations + t._count.sequenceSteps,
    })),
  });
}

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(200),
  previewText: z.string().trim().max(200).optional().nullable(),
  // A new builder email starts from a simple layout unless blocks or html are given.
  blocks: z.unknown().optional(),
  html: z.string().max(500_000).optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const built = buildTemplate({ blocks: d.html ? undefined : d.blocks ?? STARTER_BLOCKS, html: d.html, previewText: d.previewText });
  if (!built.ok) return NextResponse.json({ error: "invalid_template", problems: built.problems }, { status: 400 });

  const t = await db.emailTemplate.create({
    data: {
      name: d.name, subject: d.subject, previewText: d.previewText || null,
      blocks: built.blocks ?? undefined, html: built.html, createdById: auth.admin.id,
    },
  });
  await writeAuditLog({ adminId: auth.admin.id, action: "email_template.create", targetType: "EmailTemplate", targetId: t.id, reason: d.name });
  return NextResponse.json({ template: { id: t.id } }, { status: 201 });
}
