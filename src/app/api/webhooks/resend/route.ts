import { NextRequest, NextResponse } from "next/server";
import { createHmac, timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { suppress } from "@/lib/newsletter";

/**
 * Resend webhook (signed with Svix). Hard bounces and spam complaints add the
 * address to the suppression list, so it never gets another newsletter.
 * Set RESEND_WEBHOOK_SECRET (whsec_...) from Resend > Webhooks, and subscribe
 * to email.bounced and email.complained.
 */
function verify(secret: string, id: string, timestamp: string, body: string, header: string): boolean {
  const ts = Number.parseInt(timestamp, 10);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 5 * 60) return false;
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${body}`).digest();
  return header.split(" ").some((part) => {
    const [version, sig] = part.split(",");
    if (version !== "v1" || !sig) return false;
    const got = Buffer.from(sig, "base64");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const body = await request.text();
  const ok = verify(
    secret,
    request.headers.get("svix-id") ?? "",
    request.headers.get("svix-timestamp") ?? "",
    body,
    request.headers.get("svix-signature") ?? ""
  );
  if (!ok) return NextResponse.json({ error: "invalid_signature" }, { status: 401 });

  const event = JSON.parse(body) as { type?: string; data?: { email_id?: string; to?: string[] } };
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
  return NextResponse.json({ ok: true });
}
