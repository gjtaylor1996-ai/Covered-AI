import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashToken, suppress } from "@/lib/newsletter";

/**
 * Unsubscribe. POST only: used by the button on /unsubscribe and by mail
 * apps' built-in "Unsubscribe" (RFC 8058 one-click, via the
 * List-Unsubscribe-Post header). A GET does nothing, so link scanners that
 * open every URL in an email can't unsubscribe people by accident.
 */
export async function POST(_request: NextRequest, { params }: { params: { token: string } }) {
  const r = await db.newsletterRecipient.findUnique({
    where: { tokenHash: hashToken(params.token) },
    select: { id: true, email: true, campaignId: true, unsubscribedAt: true },
  });
  if (!r) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await suppress(r.email, "unsubscribed", r.campaignId);
  if (!r.unsubscribedAt) {
    await db.newsletterRecipient.update({ where: { id: r.id }, data: { unsubscribedAt: new Date() } });
  }
  // Don't send them anything else still queued in other campaigns.
  await db.newsletterRecipient.updateMany({ where: { email: r.email, status: "queued" }, data: { status: "suppressed" } });
  return NextResponse.json({ ok: true });
}
