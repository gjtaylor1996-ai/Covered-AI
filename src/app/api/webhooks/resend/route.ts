import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { suppress } from "@/lib/newsletter";
import { verifySvix, webhookSecrets } from "@/lib/webhook-verify";
import { handleReceivedEmail, type ReceivedEvent } from "@/lib/inbound";

export const maxDuration = 60;

/**
 * Resend webhook (signed with Svix).
 *  - email.bounced / email.complained: the address goes on the do-not-email
 *    list, so it never gets another newsletter.
 *  - email.received: a reply to one of our emails (see src/lib/inbound.ts).
 * Set RESEND_WEBHOOK_SECRET (whsec_...) from Resend > Webhooks, and subscribe
 * to email.bounced, email.complained and email.received. If inbound email uses
 * its own webhook, put its secret in RESEND_INBOUND_WEBHOOK_SECRET.
 */
export async function POST(request: NextRequest) {
  const secrets = webhookSecrets();
  if (secrets.length === 0) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const body = await request.text();
  const ok = verifySvix(
    secrets,
    {
      id: request.headers.get("svix-id") ?? "",
      timestamp: request.headers.get("svix-timestamp") ?? "",
      signature: request.headers.get("svix-signature") ?? "",
    },
    body
  );
  if (!ok) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });

  const event = JSON.parse(body) as { type?: string; data?: Record<string, unknown> & { email_id?: string; to?: string[] } };

  if (event.type === "email.bounced" || event.type === "email.complained") {
    const reason = event.type === "email.bounced" ? "bounced" : "complained";
    const recipient = event.data?.email_id
      ? await db.newsletterRecipient.findFirst({ where: { resendId: event.data.email_id }, select: { id: true, campaignId: true } })
      : null;
    for (const to of event.data?.to ?? []) await suppress(to, reason, recipient?.campaignId);
    if (recipient && reason === "bounced") {
      await db.newsletterRecipient.update({ where: { id: recipient.id }, data: { status: "bounced" } });
    }
  }

  if (event.type === "email.received") {
    const result = await handleReceivedEmail((event.data ?? {}) as ReceivedEvent);
    // An error makes Resend try again later; a retry only finishes what didn't complete.
    if (result.status === "error") return NextResponse.json({ error: result.error }, { status: 500 });
    return NextResponse.json({ ok: true, ...result });
  }
  return NextResponse.json({ ok: true });
}
