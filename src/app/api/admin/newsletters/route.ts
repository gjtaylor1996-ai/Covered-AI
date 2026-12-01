import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import {
  campaignStats,
  dailyLimit,
  extractLinks,
  isNewsletterSendingConfigured,
  newsletterFrom,
  remainingToday,
  validateTemplate,
} from "@/lib/newsletter";

/** All campaigns with headline numbers, plus sending status. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const campaigns = await db.newsletterCampaign.findMany({
    orderBy: { createdAt: "desc" },
    select: { id: true, name: true, subject: true, status: true, createdAt: true, firstSentAt: true },
  });
  const withStats = await Promise.all(campaigns.map(async (c) => ({ ...c, stats: await campaignStats(c.id) })));
  return NextResponse.json({
    campaigns: withStats,
    sending: {
      configured: isNewsletterSendingConfigured(),
      from: newsletterFrom() ?? null,
      dailyLimit: dailyLimit(),
      remainingToday: await remainingToday(),
    },
  });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(200),
  html: z.string().min(50).max(500_000),
});

/** Creates a draft campaign from pasted HTML. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const problems = validateTemplate(d.html);
  if (problems.length) return NextResponse.json({ error: "invalid_template", problems }, { status: 400 });

  const campaign = await db.newsletterCampaign.create({
    data: {
      name: d.name,
      subject: d.subject,
      html: d.html,
      links: extractLinks(d.html),
      createdById: auth.admin.id,
    },
  });
  await writeAuditLog({
    adminId: auth.admin.id,
    action: "newsletter.create",
    targetType: "NewsletterCampaign",
    targetId: campaign.id,
    reason: d.name,
  });
  return NextResponse.json({ campaign: { id: campaign.id } }, { status: 201 });
}
