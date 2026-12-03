import { countClickers } from "@/lib/click-filter";
import type { CrmStage, SequenceEnrollmentStatus } from "@prisma/client";
import { db } from "@/lib/db";
import { sendEmail, sendEmailBatch, type EmailMessage } from "@/lib/email";
import { filterToWhere, STAGE_LABELS, type CompanyFilter } from "@/lib/crm";
import { renderSubject } from "@/lib/automations";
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

// Sequences (admin only): an intro email, then follow-ups a set number of
// days apart, to CRM contacts. Someone leaves the moment they reply (marked
// by hand in the CRM), unsubscribe, bounce, or their company signs up, is
// marked "not a fit", or turns out to be a sole trader. Emails are checked
// and sent by the daily run (weekdays) or "Run now".

const DAY = 24 * 60 * 60 * 1000;

export const ENROLLMENT_LABELS: Record<SequenceEnrollmentStatus, string> = {
  active: "In the sequence",
  completed: "Finished",
  replied: "Replied",
  unsubscribed: "Unsubscribed",
  ineligible: "Stopped",
  stopped_manual: "Stopped by hand",
};

export interface Ineligible {
  status: "replied" | "unsubscribed" | "ineligible";
  reason: string;
}

interface ContactForCheck {
  email: string;
  repliedAt: Date | null;
  company: { legalForm: string; stage: CrmStage; venueId: string | null } | null;
}

const PAST_OUTREACH: CrmStage[] = ["signed_up", "onboarded", "payment_started", "first_shift_posted", "first_shift_completed", "partnered"];

/**
 * Whether this contact may be in a sequence right now, and if not, why.
 * Used when enrolling and again before every send, so a reply, a signup or
 * an unsubscribe in the meantime always wins.
 */
export function checkEligibility(c: ContactForCheck, seq: { allowUnchecked: boolean }, suppressed: boolean): Ineligible | null {
  if (suppressed) return { status: "unsubscribed", reason: "On the do-not-email list" };
  if (c.repliedAt) return { status: "replied", reason: "Has replied" };
  if (!c.company) return seq.allowUnchecked ? null : { status: "ineligible", reason: "No company on record (company type unknown)" };
  if (c.company.legalForm === "sole_trader") return { status: "ineligible", reason: "Sole trader or partnership: consent needed first" };
  if (c.company.legalForm === "unknown" && !seq.allowUnchecked) return { status: "ineligible", reason: "Company type not checked yet" };
  if (c.company.stage === "not_a_fit") return { status: "ineligible", reason: "Company marked not a fit" };
  if (PAST_OUTREACH.includes(c.company.stage)) return { status: "ineligible", reason: `Company is already ${STAGE_LABELS[c.company.stage].toLowerCase()}` };
  return null;
}

async function suppressedEmails(emails: string[]): Promise<Set<string>> {
  if (emails.length === 0) return new Set();
  const rows = await db.emailSuppression.findMany({ where: { email: { in: emails } }, select: { email: true } });
  return new Set(rows.map((r) => r.email));
}

/** Enrols contacts. Anyone not allowed (or already in it) is skipped and counted by reason. */
export async function enrolContacts(sequenceId: string, contactIds: string[], adminId: string) {
  const seq = await db.sequence.findUnique({ where: { id: sequenceId }, include: { steps: { orderBy: { position: "asc" }, take: 1 } } });
  if (!seq) return { error: "not_found" as const };
  const first = seq.steps[0];
  if (!first) return { error: "no_steps" as const };

  const contacts = await db.crmContact.findMany({
    where: { id: { in: contactIds } },
    select: { id: true, email: true, repliedAt: true, company: { select: { legalForm: true, stage: true, venueId: true } } },
  });
  const suppressed = await suppressedEmails(contacts.map((c) => c.email));
  const existing = new Set(
    (await db.sequenceEnrollment.findMany({ where: { sequenceId, contactId: { in: contacts.map((c) => c.id) } }, select: { contactId: true } })).map((e) => e.contactId)
  );

  const skipped: Record<string, number> = {};
  const skip = (reason: string) => { skipped[reason] = (skipped[reason] ?? 0) + 1; };
  const ok: string[] = [];
  for (const c of contacts) {
    if (existing.has(c.id)) { skip("Already in this sequence"); continue; }
    const problem = checkEligibility(c, seq, suppressed.has(c.email));
    if (problem) skip(problem.reason);
    else ok.push(c.id);
  }
  const due = new Date(Date.now() + first.delayDays * DAY);
  const created = await db.sequenceEnrollment.createMany({
    data: ok.map((contactId) => ({ sequenceId, contactId, nextPosition: 0, nextSendAt: due, enrolledById: adminId })),
    skipDuplicates: true,
  });
  return { enrolled: created.count, skipped };
}

/** Everyone with an email in the companies a saved CRM list matches. */
export async function contactIdsForList(listId: string): Promise<string[] | null> {
  const list = await db.crmList.findUnique({ where: { id: listId } });
  if (!list) return null;
  const rows = await db.crmContact.findMany({ where: { company: filterToWhere(list.filter as CompanyFilter) }, select: { id: true } });
  return rows.map((r) => r.id);
}

export async function stopEnrollments(
  where: { contactId?: string; enrollmentId?: string; sequenceId?: string },
  status: SequenceEnrollmentStatus,
  reason: string
): Promise<number> {
  const r = await db.sequenceEnrollment.updateMany({
    where: { status: "active", ...(where.contactId ? { contactId: where.contactId } : {}), ...(where.enrollmentId ? { id: where.enrollmentId } : {}), ...(where.sequenceId ? { sequenceId: where.sequenceId } : {}) },
    data: { status, stopReason: reason, stoppedAt: new Date(), nextSendAt: null },
  });
  return r.count;
}

export async function stopEnrollmentsForEmail(email: string, status: SequenceEnrollmentStatus, reason: string): Promise<number> {
  const contacts = await db.crmContact.findMany({ where: { email: normaliseEmail(email) }, select: { id: true } });
  let n = 0;
  for (const c of contacts) n += await stopEnrollments({ contactId: c.id }, status, reason);
  return n;
}

type DueEnrollment = Awaited<ReturnType<typeof loadDue>>[number];
async function loadDue(sequenceId: string, take: number) {
  return db.sequenceEnrollment.findMany({
    where: { sequenceId, status: "active", nextSendAt: { lte: new Date() } },
    orderBy: { nextSendAt: "asc" },
    take,
    include: { contact: { select: { id: true, email: true, firstName: true, repliedAt: true, company: { select: { id: true, name: true, firstLine: true, legalForm: true, stage: true, venueId: true } } } } },
  });
}

/**
 * Sends every due email of one sequence, within today's allowance. Each send
 * is claimed first (unique per enrolment and step), so two runs at once can
 * never send the same step twice.
 */
export async function runSequence(sequenceId: string) {
  const seq = await db.sequence.findUnique({ where: { id: sequenceId }, include: { steps: { orderBy: { position: "asc" }, include: { template: true } } } });
  if (!seq) return { error: "not_found" as const };
  if (!seq.active) return { error: "not_active" as const };
  if (!isNewsletterSendingConfigured()) return { error: "sending_not_configured" as const };

  const allowance = Math.min(100, await remainingToday());
  if (allowance === 0) return { sent: 0, failed: 0, stopped: 0, waiting: await db.sequenceEnrollment.count({ where: { sequenceId, status: "active", nextSendAt: { lte: new Date() } } }), reason: "daily_limit_reached" };

  const due = await loadDue(sequenceId, allowance);
  const suppressed = await suppressedEmails(due.map((d) => d.contact.email));

  // Re-check everyone just before sending: a reply, signup or unsubscribe since the last run wins.
  const toSend: DueEnrollment[] = [];
  let stopped = 0;
  for (const e of due) {
    const problem = checkEligibility(e.contact, seq, suppressed.has(e.contact.email));
    if (problem) {
      await stopEnrollments({ enrollmentId: e.id }, problem.status, problem.reason);
      stopped++;
    } else if (!seq.steps.find((s) => s.position === e.nextPosition)) {
      await db.sequenceEnrollment.update({ where: { id: e.id }, data: { status: "completed", stopReason: "Finished all steps", stoppedAt: new Date(), nextSendAt: null } });
    } else toSend.push(e);
  }
  if (toSend.length === 0) return { sent: 0, failed: 0, stopped, waiting: 0 };

  const tokens = toSend.map(() => newToken());
  const tokenAt = (i: number) => tokens[i]!;
  const stepOf = (e: DueEnrollment) => seq.steps.find((s) => s.position === e.nextPosition)!;
  await db.sequenceSend.createMany({
    data: toSend.map((e, i) => ({
      enrollmentId: e.id, position: e.nextPosition, email: e.contact.email, status: "failed" as const,
      error: "interrupted while sending", tokenHash: tokenAt(i).tokenHash, links: extractLinks(stepOf(e).template.html),
    })),
    skipDuplicates: true,
  });
  const claimedHashes = new Set(
    (await db.sequenceSend.findMany({ where: { tokenHash: { in: tokens.map((t) => t.tokenHash) } }, select: { tokenHash: true } })).map((r) => r.tokenHash)
  );
  const batch = toSend.map((e, i) => ({ e, t: tokenAt(i) })).filter(({ t }) => claimedHashes.has(t.tokenHash));

  const build = ({ e, t }: { e: DueEnrollment; t: { token: string } }): EmailMessage => {
    const tpl = stepOf(e).template;
    const co = e.contact.company;
    const who = { firstName: e.contact.firstName, venueName: co?.name ?? null };
    const out = renderEmail({ html: tpl.html, links: extractLinks(tpl.html) }, { ...who, firstLine: co?.firstLine ?? null }, t.token);
    return { to: [e.contact.email], subject: renderSubject(tpl.subject, who), html: out.html, text: out.text, from: newsletterFrom(), replyTo: replyToFor(t.token), headers: unsubscribeHeaders(out.oneClickUrl, replyToFor(t.token)) };
  };

  const now = new Date();
  const outcome = new Map<string, { ok: boolean; id?: string; error?: string }>(); // by tokenHash
  const bulk = await sendEmailBatch(batch.map(build));
  if (bulk.ok) {
    batch.forEach(({ t }, i) => outcome.set(t.tokenHash, { ok: true, id: bulk.ids[i] }));
  } else {
    // One bad address makes Resend reject the whole batch, so try each on its own to find it.
    for (const item of batch) {
      const r = await sendEmail(build(item));
      outcome.set(item.t.tokenHash, r.ok ? { ok: true, id: r.id } : { ok: false, error: r.error });
    }
  }

  let sent = 0, failed = 0;
  for (const { e, t } of batch) {
    const r = outcome.get(t.tokenHash)!;
    if (!r.ok) {
      failed++;
      await db.sequenceSend.update({ where: { tokenHash: t.tokenHash }, data: { error: (r.error ?? "send failed").slice(0, 300) } });
      await stopEnrollments({ enrollmentId: e.id }, "ineligible", `Email rejected: ${(r.error ?? "send failed").slice(0, 120)}`);
      continue;
    }
    sent++;
    await db.sequenceSend.update({ where: { tokenHash: t.tokenHash }, data: { status: "sent", sentAt: now, error: null, resendId: r.id ?? null } });
    const next = seq.steps.find((s) => s.position === e.nextPosition + 1);
    await db.sequenceEnrollment.update({
      where: { id: e.id },
      data: next
        ? { nextPosition: next.position, nextSendAt: new Date(now.getTime() + next.delayDays * DAY) }
        : { status: "completed", stopReason: "Finished all steps", stoppedAt: now, nextSendAt: null },
    });
    // The first email moves an outreach prospect to "Contacted".
    const co = e.contact.company;
    if (e.nextPosition === 0 && co && co.stage === "prospect" && !co.venueId) {
      await db.crmCompany.update({ where: { id: co.id }, data: { stage: "contacted" } });
      await db.crmActivity.create({ data: { companyId: co.id, contactId: e.contact.id, type: "stage_change", body: `Stage: Prospect to Contacted (sequence "${seq.name}")` } });
    }
  }
  const waiting = await db.sequenceEnrollment.count({ where: { sequenceId, status: "active", nextSendAt: { lte: new Date() } } });
  return { sent, failed, stopped, waiting };
}

/** Every active sequence. The daily run skips weekends (UTC); "Run now" doesn't. */
export async function runAllSequences(opts: { skipWeekends?: boolean } = {}) {
  const day = new Date().getUTCDay();
  if (opts.skipWeekends && (day === 0 || day === 6)) return [{ skipped: "weekend" }];
  const active = await db.sequence.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { createdAt: "asc" } });
  const results: Record<string, unknown>[] = [];
  for (const s of active) results.push({ id: s.id, name: s.name, ...(await runSequence(s.id)) });
  return results;
}

/** Numbers for a sequence: where people are, and how each step is doing. */
export async function sequenceStats(sequenceId: string) {
  const [byStatus, steps, due] = await Promise.all([
    db.sequenceEnrollment.groupBy({ by: ["status"], where: { sequenceId }, _count: true }),
    db.sequenceStep.findMany({ where: { sequenceId }, orderBy: { position: "asc" }, select: { position: true } }),
    db.sequenceEnrollment.count({ where: { sequenceId, status: "active", nextSendAt: { lte: new Date() } } }),
  ]);
  const count = (s: string) => byStatus.find((b) => b.status === s)?._count ?? 0;
  const perStep = await Promise.all(
    steps.map(async ({ position }) => {
      const where = { position, status: "sent" as const, enrollment: { sequenceId } };
      const [sent, opened, clickedRows] = await Promise.all([
        db.sequenceSend.count({ where }),
        db.sequenceSend.count({ where: { ...where, firstOpenedAt: { not: null } } }),
        db.sequenceSend.findMany({ where: { ...where, firstClickedAt: { not: null } }, select: { sentAt: true, clicks: { select: { linkIndex: true, createdAt: true } } } }),
      ]);
      const { clicked } = countClickers(clickedRows);
      return { position, sent, opened, clicked, openRate: sent ? Math.round((opened / sent) * 1000) / 10 : 0, clickRate: sent ? Math.round((clicked / sent) * 1000) / 10 : 0 };
    })
  );
  return {
    total: byStatus.reduce((a, b) => a + b._count, 0),
    active: count("active"), completed: count("completed"), replied: count("replied"),
    unsubscribed: count("unsubscribed"), stopped: count("ineligible") + count("stopped_manual"),
    dueNow: due, perStep,
  };
}
