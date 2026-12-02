import { db } from "@/lib/db";
import { hashToken, suppress } from "@/lib/newsletter";

// Open, click and unsubscribe handling shared by newsletters and automations.
// Each email carries one random token; only its SHA-256 hash is stored, on
// either a NewsletterRecipient or an AutomationSend row.

export async function recordOpen(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  const r = await db.newsletterRecipient.findUnique({ where: { tokenHash }, select: { id: true, firstOpenedAt: true } });
  if (r) {
    await db.newsletterRecipient.update({
      where: { id: r.id },
      data: { openCount: { increment: 1 }, ...(r.firstOpenedAt ? {} : { firstOpenedAt: new Date() }) },
    });
    return;
  }
  const s = await db.automationSend.findUnique({ where: { tokenHash }, select: { id: true, firstOpenedAt: true } });
  if (s) {
    await db.automationSend.update({
      where: { id: s.id },
      data: { openCount: { increment: 1 }, ...(s.firstOpenedAt ? {} : { firstOpenedAt: new Date() }) },
    });
  }
}

/**
 * Records a click and returns where to send the person: one of that email's
 * own links (by position), or null if the token or position is unknown.
 */
export async function recordClick(token: string, index: number): Promise<string | null> {
  if (!Number.isInteger(index) || index < 0) return null;
  const tokenHash = hashToken(token);
  const now = new Date();

  const r = await db.newsletterRecipient.findUnique({
    where: { tokenHash },
    select: { id: true, firstClickedAt: true, firstOpenedAt: true, campaign: { select: { links: true } } },
  });
  if (r) {
    const target = ((r.campaign.links ?? []) as string[])[index];
    if (!target) return null;
    await db.$transaction([
      db.newsletterClick.create({ data: { recipientId: r.id, linkIndex: index } }),
      db.newsletterRecipient.update({
        where: { id: r.id },
        data: {
          clickCount: { increment: 1 },
          ...(r.firstClickedAt ? {} : { firstClickedAt: now }),
          // A click proves the email was opened, even if images were blocked.
          ...(r.firstOpenedAt ? {} : { firstOpenedAt: now }),
        },
      }),
    ]);
    return target;
  }

  const s = await db.automationSend.findUnique({
    where: { tokenHash },
    select: { id: true, firstClickedAt: true, firstOpenedAt: true, links: true },
  });
  if (s) {
    const target = ((s.links ?? []) as string[])[index];
    if (!target) return null;
    await db.$transaction([
      db.automationClick.create({ data: { sendId: s.id, linkIndex: index } }),
      db.automationSend.update({
        where: { id: s.id },
        data: {
          clickCount: { increment: 1 },
          ...(s.firstClickedAt ? {} : { firstClickedAt: now }),
          ...(s.firstOpenedAt ? {} : { firstOpenedAt: now }),
        },
      }),
    ]);
    return target;
  }
  return null;
}

/** Unsubscribes the owner of a token from all marketing email. False if the token is unknown. */
export async function unsubscribeToken(token: string): Promise<boolean> {
  const tokenHash = hashToken(token);
  const now = new Date();
  const r = await db.newsletterRecipient.findUnique({ where: { tokenHash }, select: { id: true, email: true, campaignId: true, unsubscribedAt: true } });
  const s = r ? null : await db.automationSend.findUnique({ where: { tokenHash }, select: { id: true, email: true, unsubscribedAt: true } });
  const email = r?.email ?? s?.email;
  if (!email) return false;

  await suppress(email, "unsubscribed", r?.campaignId ?? null);
  if (r && !r.unsubscribedAt) await db.newsletterRecipient.update({ where: { id: r.id }, data: { unsubscribedAt: now } });
  if (s && !s.unsubscribedAt) await db.automationSend.update({ where: { id: s.id }, data: { unsubscribedAt: now } });
  // Nothing still queued in any newsletter goes to them either.
  await db.newsletterRecipient.updateMany({ where: { email: email.toLowerCase(), status: "queued" }, data: { status: "suppressed" } });
  return true;
}
