import { db } from "@/lib/db";
import { isTooSoon } from "@/lib/click-filter";
import { hashToken, suppress } from "@/lib/newsletter";
import { stopEnrollmentsForEmail } from "@/lib/sequences";

// Open, click and unsubscribe handling shared by newsletters, automations and
// sequences. Each email carries one random token; only its SHA-256 hash is
// stored, on a NewsletterRecipient, AutomationSend or SequenceSend row.

export async function recordOpen(token: string): Promise<void> {
  const tokenHash = hashToken(token);
  const now = new Date();
  const select = { id: true, sentAt: true, firstOpenedAt: true, laterOpenedAt: true } as const;
  const changes = (row: { sentAt: Date | null; firstOpenedAt: Date | null; laterOpenedAt: Date | null }) => ({
    openCount: { increment: 1 },
    ...(row.firstOpenedAt ? {} : { firstOpenedAt: now }),
    // Kept separately so an automatic open on arrival doesn't hide a later real one.
    ...(row.sentAt && !isTooSoon(row.sentAt, now)
      ? { laterOpenCount: { increment: 1 }, ...(row.laterOpenedAt ? {} : { laterOpenedAt: now }) }
      : {}),
  });

  const r = await db.newsletterRecipient.findUnique({ where: { tokenHash }, select });
  if (r) {
    await db.newsletterRecipient.update({ where: { id: r.id }, data: changes(r) });
    return;
  }
  const a = await db.automationSend.findUnique({ where: { tokenHash }, select });
  if (a) {
    await db.automationSend.update({ where: { id: a.id }, data: changes(a) });
    return;
  }
  const s = await db.sequenceSend.findUnique({ where: { tokenHash }, select });
  if (s) await db.sequenceSend.update({ where: { id: s.id }, data: changes(s) });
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

  const a = await db.automationSend.findUnique({ where: { tokenHash }, select: { id: true, firstClickedAt: true, firstOpenedAt: true, links: true } });
  if (a) {
    const target = ((a.links ?? []) as string[])[index];
    if (!target) return null;
    await db.$transaction([
      db.automationClick.create({ data: { sendId: a.id, linkIndex: index } }),
      db.automationSend.update({
        where: { id: a.id },
        data: { clickCount: { increment: 1 }, ...(a.firstClickedAt ? {} : { firstClickedAt: now }), ...(a.firstOpenedAt ? {} : { firstOpenedAt: now }) },
      }),
    ]);
    return target;
  }

  const s = await db.sequenceSend.findUnique({ where: { tokenHash }, select: { id: true, firstClickedAt: true, firstOpenedAt: true, links: true } });
  if (s) {
    const target = ((s.links ?? []) as string[])[index];
    if (!target) return null;
    await db.$transaction([
      db.sequenceClick.create({ data: { sendId: s.id, linkIndex: index } }),
      db.sequenceSend.update({
        where: { id: s.id },
        data: { clickCount: { increment: 1 }, ...(s.firstClickedAt ? {} : { firstClickedAt: now }), ...(s.firstOpenedAt ? {} : { firstOpenedAt: now }) },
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
  const a = r ? null : await db.automationSend.findUnique({ where: { tokenHash }, select: { id: true, email: true, unsubscribedAt: true } });
  const s = r || a ? null : await db.sequenceSend.findUnique({ where: { tokenHash }, select: { id: true, email: true, unsubscribedAt: true } });
  const email = r?.email ?? a?.email ?? s?.email;
  if (!email) return false;

  await suppress(email, "unsubscribed", r?.campaignId ?? null);
  if (r && !r.unsubscribedAt) await db.newsletterRecipient.update({ where: { id: r.id }, data: { unsubscribedAt: now } });
  if (a && !a.unsubscribedAt) await db.automationSend.update({ where: { id: a.id }, data: { unsubscribedAt: now } });
  if (s && !s.unsubscribedAt) await db.sequenceSend.update({ where: { id: s.id }, data: { unsubscribedAt: now } });
  // Nothing still queued in any newsletter, and no further sequence emails, go to them either.
  await db.newsletterRecipient.updateMany({ where: { email: email.toLowerCase(), status: "queued" }, data: { status: "suppressed" } });
  await stopEnrollmentsForEmail(email, "unsubscribed", "Unsubscribed");
  return true;
}
