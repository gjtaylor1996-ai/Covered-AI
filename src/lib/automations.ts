import { countClickers } from "@/lib/click-filter";
import type { AutomationTrigger, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { sendEmailBatch, type EmailMessage } from "@/lib/email";
import {
  extractLinks,
  isNewsletterSendingConfigured,
  newToken,
  newsletterFrom,
  newsletterReplyTo,
  normaliseEmail,
  remainingToday,
  renderEmail,
  replyToFor,
  unsubscribeHeaders,
} from "@/lib/newsletter";

// Automated emails (admin only). Each automation watches for one situation
// in the app, waits a set number of days, then emails each person once.
// They're nudges about the person's own account (finish setting up, post a
// first shift, connect payouts), not offers, but they still carry an
// unsubscribe link and respect the suppression list.

export interface TriggerInfo {
  label: string;
  audience: "venue" | "worker";
  description: string; // "Sends when ..."
  delayHelp: string; // what the delay counts from
  defaultDelayDays: number;
}

export const TRIGGERS: Record<AutomationTrigger, TriggerInfo> = {
  venue_onboarding_incomplete: {
    label: "Venue hasn't finished setting up",
    audience: "venue",
    description: "A venue signed up but hasn't finished the set-up steps.",
    delayHelp: "days after the venue signed up",
    defaultDelayDays: 2,
  },
  venue_no_shift_posted: {
    label: "Venue hasn't posted a shift",
    audience: "venue",
    description: "A venue signed up but hasn't posted its first shift.",
    delayHelp: "days after the venue signed up",
    defaultDelayDays: 3,
  },
  venue_inactive: {
    label: "Venue has gone quiet",
    audience: "venue",
    description: "A venue has posted shifts before, but none recently.",
    delayHelp: "days since the venue last posted a shift",
    defaultDelayDays: 30,
  },
  worker_onboarding_incomplete: {
    label: "Worker hasn't finished setting up",
    audience: "worker",
    description: "A worker signed up but hasn't finished the set-up steps.",
    delayHelp: "days after the worker signed up",
    defaultDelayDays: 2,
  },
  worker_verification_incomplete: {
    label: "Worker hasn't submitted ID or right to work",
    audience: "worker",
    description: "A worker hasn't submitted their ID check or right-to-work details, so venues can't find them yet.",
    delayHelp: "days after the worker signed up",
    defaultDelayDays: 2,
  },
  worker_payout_not_connected: {
    label: "Verified worker hasn't connected payouts",
    audience: "worker",
    description: "A worker is verified but hasn't linked a bank account, so they can't be paid.",
    delayHelp: "days after the worker signed up",
    defaultDelayDays: 3,
  },
};

export interface Candidate {
  targetId: string;
  email: string;
  firstName: string | null;
  venueName: string | null;
}

const DAY = 24 * 60 * 60 * 1000;

/** Switching an automation on also covers people who hit the wait time this many days before. */
export const CATCH_UP_DAYS = 7;

/**
 * Who qualifies right now: people who reached the wait time after the
 * automation was switched on, or in the CATCH_UP_DAYS before. Nobody older
 * is ever emailed, so switching on doesn't email everyone from the past.
 * For a switched-off automation (preview), "switched on" means now.
 */
export async function findCandidates(a: { trigger: AutomationTrigger; delayDays: number; enabledAt: Date | null }): Promise<Candidate[]> {
  const now = Date.now();
  const due = new Date(now - a.delayDays * DAY); // reference date must be on or before this
  const since = new Date((a.enabledAt?.getTime() ?? now) - (a.delayDays + CATCH_UP_DAYS) * DAY); // ...and on or after this
  const window = { lte: due, gte: since };
  const activeUser = { suspendedAt: null };

  if (TRIGGERS[a.trigger].audience === "venue") {
    let where: Prisma.VenueWhereInput;
    if (a.trigger === "venue_onboarding_incomplete") where = { onboardingCompletedAt: null, createdAt: window };
    else if (a.trigger === "venue_no_shift_posted") where = { shifts: { none: {} }, createdAt: window };
    else where = { shifts: { some: {} } };

    const venues = await db.venue.findMany({
      where,
      select: {
        id: true,
        name: true,
        members: { where: { user: activeUser }, select: { role: true, user: { select: { email: true } } } },
        ...(a.trigger === "venue_inactive" ? { shifts: { orderBy: { createdAt: "desc" as const }, take: 1, select: { createdAt: true } } } : {}),
      },
    });
    return venues
      .filter((v) => {
        if (a.trigger !== "venue_inactive") return true;
        const last = (v as unknown as { shifts: { createdAt: Date }[] }).shifts[0]?.createdAt;
        return Boolean(last && last <= due && last >= since);
      })
      .map((v): Candidate | null => {
        const owner = v.members.find((m) => m.role === "owner") ?? v.members[0];
        return owner ? { targetId: v.id, email: normaliseEmail(owner.user.email), firstName: null, venueName: v.name } : null;
      })
      .filter((c): c is Candidate => c !== null);
  }

  let where: Prisma.WorkerProfileWhereInput;
  if (a.trigger === "worker_onboarding_incomplete") where = { onboardingCompletedAt: null };
  else if (a.trigger === "worker_verification_incomplete") {
    where = {
      OR: [
        { idVerificationStatus: "pending", idVerificationSubmittedAt: null },
        { rightToWorkStatus: "pending", rightToWorkSubmittedAt: null },
      ],
    };
  } else where = { idVerificationStatus: "verified", rightToWorkStatus: "verified", bankAccountConnected: false };

  const workers = await db.workerProfile.findMany({
    where: { ...where, createdAt: window, user: activeUser },
    select: { id: true, name: true, user: { select: { email: true } } },
  });
  return workers.map((w) => ({
    targetId: w.id,
    email: normaliseEmail(w.user.email),
    firstName: w.name.trim().split(/\s+/)[0] || null,
    venueName: null,
  }));
}

/** People who qualify and haven't had this automation yet. */
export async function pendingCandidates(automation: { id: string; trigger: AutomationTrigger; delayDays: number; enabledAt: Date | null }) {
  const all = await findCandidates(automation);
  if (all.length === 0) return [];
  const done = new Set(
    (await db.automationSend.findMany({
      where: { automationId: automation.id, targetId: { in: all.map((c) => c.targetId) } },
      select: { targetId: true },
    })).map((s) => s.targetId)
  );
  return all.filter((c) => !done.has(c.targetId));
}

/**
 * Sends one automation to everyone who qualifies, within today's allowance.
 * Each send row is created (claimed) before sending; the unique
 * (automation, person) index means two runs at once can't email anyone twice.
 */
export async function runAutomation(automationId: string) {
  const a = await db.automation.findUnique({ where: { id: automationId }, include: { template: true } });
  if (!a) return { error: "not_found" as const };
  if (!a.enabled) return { error: "not_enabled" as const };
  if (!isNewsletterSendingConfigured()) return { error: "sending_not_configured" as const };

  const candidates = await pendingCandidates(a);
  const suppressed = new Set(
    (await db.emailSuppression.findMany({ where: { email: { in: candidates.map((c) => c.email) } }, select: { email: true } })).map((s) => s.email)
  );
  // Record suppressed people once, so they aren't re-checked every day.
  const skip = candidates.filter((c) => suppressed.has(c.email));
  if (skip.length) {
    await db.automationSend.createMany({
      data: skip.map((c) => ({ automationId: a.id, targetId: c.targetId, email: c.email, status: "suppressed" as const })),
      skipDuplicates: true,
    });
  }

  const allowance = Math.min(100, await remainingToday());
  const toSend = candidates.filter((c) => !suppressed.has(c.email)).slice(0, allowance);
  const waiting = candidates.length - skip.length - toSend.length;
  if (toSend.length === 0) {
    await db.automation.update({ where: { id: a.id }, data: { lastRunAt: new Date() } });
    return { sent: 0, failed: 0, skipped: skip.length, waiting };
  }

  const links = extractLinks(a.template.html);
  const tokens = toSend.map(() => newToken());
  const tokenAt = (i: number) => tokens[i]!;
  await db.automationSend.createMany({
    data: toSend.map((c, i) => ({
      automationId: a.id, targetId: c.targetId, email: c.email, status: "failed" as const,
      error: "interrupted while sending", tokenHash: tokenAt(i).tokenHash, links,
    })),
    skipDuplicates: true,
  });
  const claimed = new Set(
    (await db.automationSend.findMany({ where: { tokenHash: { in: tokens.map((t) => t.tokenHash) } }, select: { tokenHash: true } })).map((r) => r.tokenHash)
  );
  const batch = toSend.map((c, i) => ({ c, t: tokenAt(i) })).filter(({ t }) => claimed.has(t.tokenHash));

  const messages: EmailMessage[] = batch.map(({ c, t }) => {
    const out = renderEmail({ html: a.template.html, links }, { venueName: c.venueName, firstName: c.firstName, firstLine: null }, t.token);
    return {
      to: [c.email],
      subject: renderSubject(a.template.subject, c),
      html: out.html,
      text: out.text,
      from: newsletterFrom(),
      replyTo: replyToFor(t.token),
      headers: unsubscribeHeaders(out.oneClickUrl, replyToFor(t.token)),
    };
  });
  const result = await sendEmailBatch(messages);
  const now = new Date();
  if (!result.ok) {
    await db.automationSend.updateMany({ where: { tokenHash: { in: batch.map(({ t }) => t.tokenHash) } }, data: { error: result.error.slice(0, 300) } });
    await db.automation.update({ where: { id: a.id }, data: { lastRunAt: now } });
    return { sent: 0, failed: batch.length, skipped: skip.length, waiting, error: result.error };
  }
  await db.$transaction(
    batch.map(({ t }, i) =>
      db.automationSend.update({ where: { tokenHash: t.tokenHash }, data: { status: "sent", sentAt: now, error: null, resendId: result.ids[i] ?? null } })
    )
  );
  await db.automation.update({ where: { id: a.id }, data: { lastRunAt: now } });
  return { sent: batch.length, failed: 0, skipped: skip.length, waiting };
}

/** Subjects can use {{first_name}} and {{venue_name}} too (plain text, no HTML). */
export function renderSubject(subject: string, c: { firstName: string | null; venueName: string | null }): string {
  return subject
    .split("{{first_name}}").join(c.firstName || "there")
    .split("{{venue_name}}").join(c.venueName || "your venue");
}

/** Runs every switched-on automation. Used by the daily cron and "Run all now". */
export async function runAllAutomations() {
  const enabled = await db.automation.findMany({ where: { enabled: true }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  const results: Record<string, unknown>[] = [];
  for (const a of enabled) results.push({ id: a.id, name: a.name, ...(await runAutomation(a.id)) });
  return results;
}

export async function automationStats(automationId: string) {
  const [sent, failed, suppressed, opened, clickedRows, unsubscribed] = await Promise.all([
    db.automationSend.count({ where: { automationId, status: "sent" } }),
    db.automationSend.count({ where: { automationId, status: "failed" } }),
    db.automationSend.count({ where: { automationId, status: "suppressed" } }),
    db.automationSend.count({ where: { automationId, status: "sent", firstOpenedAt: { not: null } } }),
    db.automationSend.findMany({ where: { automationId, status: "sent", firstClickedAt: { not: null } }, select: { sentAt: true, clicks: { select: { linkIndex: true, createdAt: true } } } }),
    db.automationSend.count({ where: { automationId, unsubscribedAt: { not: null } } }),
  ]);
  const rate = (n: number) => (sent ? Math.round((n / sent) * 1000) / 10 : 0);
  const { clicked, automaticOnly } = countClickers(clickedRows);
  return { sent, failed, suppressed, opened, clicked, automaticOnly, unsubscribed, openRate: rate(opened), clickRate: rate(clicked) };
}
