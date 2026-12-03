import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { ENGAGEMENT_SELECT, withLikelyReal } from "@/lib/click-filter";
import { campaignStats, isNewsletterSendingConfigured, linkStats, remainingToday, renderNewsletter } from "@/lib/newsletter";

/** One campaign: stats, per-link clicks, recipients, and a preview. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const c = await db.newsletterCampaign.findUnique({ where: { id: params.id } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const links = c.links as string[];
  const recipients = await db.newsletterRecipient.findMany({
    where: { campaignId: c.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true, email: true, venueName: true, status: true, error: true, unsubscribedAt: true, ...ENGAGEMENT_SELECT,
    },
  });
  // Likely real clickers first, then likely real opens; otherwise the order added.
  const time = (d: Date | null) => d?.getTime() ?? 0;
  const shownRecipients = recipients
    .map(withLikelyReal)
    .sort((a, b) => time(b.firstClickedAt) - time(a.firstClickedAt) || time(b.firstOpenedAt) - time(a.firstOpenedAt));
  const sample = recipients.find((r) => r.venueName) ?? null;
  const preview = renderNewsletter(
    { html: c.html, subject: c.subject, links },
    { venueName: sample?.venueName ?? "The Example Arms", firstLine: null },
    null
  ).html;
  return NextResponse.json({
    campaign: {
      id: c.id, name: c.name, subject: c.subject, status: c.status,
      createdAt: c.createdAt, firstSentAt: c.firstSentAt,
    },
    stats: await campaignStats(c.id),
    links: await linkStats(c.id, links),
    recipients: shownRecipients,
    preview,
    crmLists: await db.crmList.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    sending: { configured: isNewsletterSendingConfigured(), remainingToday: await remainingToday() },
  });
}

/** Deletes a campaign that hasn't sent anything yet. */
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const c = await db.newsletterCampaign.findUnique({ where: { id: params.id } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (c.firstSentAt) return NextResponse.json({ error: "already_sent" }, { status: 400 });
  await db.newsletterCampaign.delete({ where: { id: c.id } });
  await writeAuditLog({ adminId: auth.admin.id, action: "newsletter.delete", targetType: "NewsletterCampaign", targetId: c.id, reason: c.name });
  return NextResponse.json({ ok: true });
}
