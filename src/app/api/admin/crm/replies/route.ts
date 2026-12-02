import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { isNewsletterSendingConfigured, newsletterReplyTo, replyDomain } from "@/lib/newsletter";
import { webhookSecrets } from "@/lib/webhook-verify";

/** Replies the app has received, newest first, and whether automatic reply detection is set up. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const rows = await db.inboundReply.findMany({ orderBy: { receivedAt: "desc" }, take: 100 });
  const contacts = await db.crmContact.findMany({
    where: { id: { in: rows.map((r) => r.contactId).filter((x): x is string => Boolean(x)) } },
    select: { id: true, email: true, firstName: true, lastName: true, company: { select: { id: true, name: true } } },
  });
  const byId = new Map(contacts.map((c) => [c.id, c]));
  return NextResponse.json({
    setup: {
      replyDomain: replyDomain(),
      webhookConfigured: webhookSecrets().length > 0,
      sendingConfigured: isNewsletterSendingConfigured(),
      forwardTo: process.env.REPLY_FORWARD_TO?.trim() || newsletterReplyTo(),
    },
    replies: rows.map((r) => {
      const c = r.contactId ? byId.get(r.contactId) : null;
      return {
        id: r.id, receivedAt: r.receivedAt, fromEmail: r.fromEmail, subject: r.subject, snippet: r.snippet, outcome: r.outcome, source: r.source,
        contact: c ? { id: c.id, name: [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email, company: c.company } : null,
      };
    }),
  });
}
