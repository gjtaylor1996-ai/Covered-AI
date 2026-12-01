import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { sendEmail } from "@/lib/email";
import { isNewsletterSendingConfigured, newsletterFrom, newsletterReplyTo, renderNewsletter } from "@/lib/newsletter";

const schema = z.object({ email: z.string().trim().email(), venueName: z.string().trim().max(120).optional() });

/** Sends one test copy. Links aren't tracked and nothing is recorded. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  if (!isNewsletterSendingConfigured()) return NextResponse.json({ error: "sending_not_configured" }, { status: 503 });
  const c = await db.newsletterCampaign.findUnique({ where: { id: params.id } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  const out = renderNewsletter(
    { html: c.html, subject: c.subject, links: c.links as string[] },
    { venueName: parsed.data.venueName || "The Example Arms", firstLine: null },
    null
  );
  const sent = await sendEmail({
    to: [parsed.data.email],
    subject: `[TEST] ${c.subject}`,
    html: out.html,
    text: out.text,
    from: newsletterFrom(),
    replyTo: newsletterReplyTo(),
  });
  if (!sent.ok) return NextResponse.json({ error: "send_failed", detail: sent.error }, { status: 502 });
  return NextResponse.json({ ok: true });
}
