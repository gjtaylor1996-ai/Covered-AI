import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { dailyLimit, isNewsletterSendingConfigured, newsletterFrom, remainingToday } from "@/lib/newsletter";

/** Marketing overview: the last 30 days across newsletters and automations. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const nl = { sentAt: { gt: since }, status: "sent" as const };
  const au = { sentAt: { gt: since }, status: "sent" as const };
  const [nSent, nOpen, nClick, nUnsub, aSent, aOpen, aClick, aUnsub, suppressed, templates, automations, activeAutomations, campaigns] = await Promise.all([
    db.newsletterRecipient.count({ where: nl }),
    db.newsletterRecipient.count({ where: { ...nl, firstOpenedAt: { not: null } } }),
    db.newsletterRecipient.count({ where: { ...nl, firstClickedAt: { not: null } } }),
    db.newsletterRecipient.count({ where: { ...nl, unsubscribedAt: { not: null } } }),
    db.automationSend.count({ where: au }),
    db.automationSend.count({ where: { ...au, firstOpenedAt: { not: null } } }),
    db.automationSend.count({ where: { ...au, firstClickedAt: { not: null } } }),
    db.automationSend.count({ where: { ...au, unsubscribedAt: { not: null } } }),
    db.emailSuppression.count(),
    db.emailTemplate.count(),
    db.automation.count(),
    db.automation.count({ where: { enabled: true } }),
    db.newsletterCampaign.count(),
  ]);
  const sent = nSent + aSent;
  const rate = (n: number) => (sent ? Math.round((n / sent) * 1000) / 10 : 0);
  return NextResponse.json({
    last30: {
      sent, newslettersSent: nSent, automationsSent: aSent,
      openRate: rate(nOpen + aOpen), clickRate: rate(nClick + aClick), unsubscribed: nUnsub + aUnsub,
    },
    counts: { templates, automations, activeAutomations, campaigns, suppressed },
    sending: { configured: isNewsletterSendingConfigured(), from: newsletterFrom() ?? null, dailyLimit: dailyLimit(), remainingToday: await remainingToday() },
  });
}
