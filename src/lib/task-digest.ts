import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml, isNewsletterSendingConfigured, newsletterFrom } from "@/lib/newsletter";
import { getSiteUrl } from "@/lib/site-url";
import { addDays, bucketOf, dueFromString, dueToString, londonToday } from "@/lib/crm-tasks";

// The morning task email: overdue and due-today follow-ups, sent to your team
// each weekday. An internal email (no marketing, nothing to unsubscribe from),
// like the weekly worker summary. It isn't sent on quiet days.

const KIND_LABEL = { call: "Call", email: "Email", visit: "Visit", other: "Task" } as const;
const MAX_IN_EMAIL = 30;

export interface DigestTask {
  id: string;
  title: string;
  kind: keyof typeof KIND_LABEL;
  dueDate: string;
  bucket: "overdue" | "today";
  notes: string | null;
  company: { id: string; name: string } | null;
  contactName: string | null;
}

/** Open tasks that are overdue or due today (UK date), oldest first. */
export async function getDigestTasks(today: string = londonToday()): Promise<{ tasks: DigestTask[]; total: number }> {
  const where = { doneAt: null, dueAt: { lt: dueFromString(addDays(today, 1)) } };
  const [total, rows] = await Promise.all([
    db.crmTask.count({ where }),
    db.crmTask.findMany({
      where,
      orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }],
      take: MAX_IN_EMAIL,
      select: {
        id: true, title: true, kind: true, dueAt: true, notes: true,
        company: { select: { id: true, name: true } },
        contact: { select: { firstName: true, lastName: true, email: true, company: { select: { id: true, name: true } } } },
      },
    }),
  ]);
  const tasks = rows.map((t): DigestTask => ({
    id: t.id, title: t.title, kind: t.kind, dueDate: dueToString(t.dueAt), notes: t.notes,
    bucket: bucketOf(t.dueAt, null, today) === "overdue" ? "overdue" : "today",
    company: t.company ?? t.contact?.company ?? null,
    contactName: t.contact ? [t.contact.firstName, t.contact.lastName].filter(Boolean).join(" ") || t.contact.email : null,
  }));
  return { tasks, total };
}

/**
 * Who gets the email: TASK_DIGEST_TO if set (comma-separated; "none" switches
 * it off), otherwise every ops manager and super admin. Reviewers can't change
 * tasks, so they aren't emailed.
 */
export async function getDigestRecipients(): Promise<string[]> {
  const override = process.env.TASK_DIGEST_TO?.trim();
  if (override) {
    if (override.toLowerCase() === "none") return [];
    return override.split(",").map((e) => e.trim()).filter(Boolean);
  }
  const admins = await db.adminUser.findMany({
    where: { role: { in: ["ops_manager", "super_admin"] }, user: { suspendedAt: null } },
    select: { user: { select: { email: true } } },
  });
  return admins.map((a) => a.user.email);
}

const fmtDay = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function buildTaskDigest(tasks: DigestTask[], total: number, today: string, siteUrl: string) {
  const base = siteUrl.replace(/\/$/, "");
  const link = `${base}/admin/crm/tasks`;
  const overdue = tasks.filter((t) => t.bucket === "overdue");
  const dueToday = tasks.filter((t) => t.bucket === "today");
  const more = total - tasks.length;
  const counts = [dueToday.length ? `${dueToday.length} due today` : "", overdue.length ? `${overdue.length} overdue` : ""].filter(Boolean).join(", ");
  const subject = `Covered tasks: ${counts || "nothing due"}`;

  const who = (t: DigestTask) => [t.company?.name, t.contactName].filter(Boolean).join(" · ");
  const textLine = (t: DigestTask) => `- ${KIND_LABEL[t.kind]}: ${t.title}${who(t) ? ` (${who(t)})` : ""}${t.bucket === "overdue" ? ` [was due ${fmtDay(t.dueDate)}]` : ""}${t.notes ? `\n    ${t.notes}` : ""}`;
  const text = [
    `Covered tasks for ${fmtDay(today)}`,
    ``,
    ...(dueToday.length ? [`Due today (${dueToday.length})`, ...dueToday.map(textLine), ``] : []),
    ...(overdue.length ? [`Overdue (${overdue.length})`, ...overdue.map(textLine), ``] : []),
    ...(more > 0 ? [`...and ${more} more. See them all in the CRM.`, ``] : []),
    `Open your tasks: ${link}`,
  ].join("\n");

  const row = (t: DigestTask) => {
    const company = t.company ? `<a href="${base}/admin/crm/companies/${t.company.id}" style="color:#9a5f12;">${escapeHtml(t.company.name)}</a>` : "";
    const contact = t.contactName ? `<span style="color:#6b7a79;">${escapeHtml(t.contactName)}</span>` : "";
    return `<tr><td style="padding:10px 0;border-bottom:1px solid #e0dac6;font-size:14px;line-height:21px;color:#3a423e;">
<strong style="color:#1f2623;">${KIND_LABEL[t.kind]}:</strong> ${escapeHtml(t.title)}${t.bucket === "overdue" ? ` <span style="color:#b0463a;font-size:12px;">was due ${fmtDay(t.dueDate)}</span>` : ""}
${company || contact ? `<div style="font-size:13px;">${[company, contact].filter(Boolean).join(" &middot; ")}</div>` : ""}
${t.notes ? `<div style="font-size:12.5px;color:#6b7a79;">${escapeHtml(t.notes)}</div>` : ""}</td></tr>`;
  };
  const section = (title: string, color: string, items: DigestTask[]) =>
    items.length
      ? `<tr><td style="padding:16px 24px 0 24px;"><div style="font-size:12px;letter-spacing:2px;color:${color};font-weight:700;">${title.toUpperCase()} (${items.length})</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items.map(row).join("")}</table></td></tr>`
      : "";

  const html = `<!doctype html><html><body style="margin:0;background:#e7e1ce;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="width:560px;max-width:100%;background:#fbf9f2;border-radius:10px;">
<tr><td style="background:#1f2623;border-radius:10px 10px 0 0;padding:20px 24px;color:#e7e1ce;font-size:20px;font-weight:700;letter-spacing:3px;">COVERED <span style="font-size:12px;letter-spacing:1px;color:#b9c2bf;font-weight:400;">&nbsp;tasks for ${fmtDay(today)}</span></td></tr>
<tr><td style="padding:22px 24px 0 24px;color:#1f2623;font-size:16px;line-height:24px;"><strong style="font-size:26px;">${escapeHtml(counts || "Nothing due")}</strong></td></tr>
${section("Due today", "#9a5f12", dueToday)}${section("Overdue", "#b0463a", overdue)}
${more > 0 ? `<tr><td style="padding:12px 24px 0 24px;font-size:13px;color:#6b7a79;">...and ${more} more. See them all in the CRM.</td></tr>` : ""}
<tr><td style="padding:20px 24px 24px 24px;"><a href="${link}" style="display:inline-block;background:#e19a33;color:#1f2623;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:6px;font-size:15px;">Open your tasks</a>
<div style="font-size:12px;color:#6b7a79;padding-top:14px;">Sent each weekday morning when there is something due. An internal email: nothing to unsubscribe from.</div></td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/**
 * Sends the digest. Does nothing (and says why) on a day with nothing due or
 * when sending isn't set up. `to` overrides the recipients (used for "email
 * me this list").
 */
export async function sendTaskDigest(opts: { to?: string[] } = {}) {
  if (!isNewsletterSendingConfigured()) return { sent: false as const, reason: "sending_not_configured" as const };
  const to = opts.to ?? (await getDigestRecipients());
  if (to.length === 0) return { sent: false as const, reason: "no_recipients" as const };
  const today = londonToday();
  const { tasks, total } = await getDigestTasks(today);
  if (total === 0) return { sent: false as const, reason: "nothing_due" as const };

  const mail = buildTaskDigest(tasks, total, today, getSiteUrl());
  const result = await sendEmail({ to, ...mail, from: newsletterFrom() });
  if (!result.ok) return { sent: false as const, reason: "send_failed" as const, detail: result.error };
  return { sent: true as const, to: to.length, tasks: total };
}
