import { db } from "@/lib/db";
import { sendEmail } from "@/lib/email";
import { escapeHtml, newsletterFrom, newsletterReplyTo, normaliseEmail, replyRefFromAddress, suppress } from "@/lib/newsletter";
import { stopEnrollments } from "@/lib/sequences";
import { dueFromString, londonToday } from "@/lib/crm-tasks";
import { getSiteUrl } from "@/lib/site-url";

// Automatic reply detection. Every marketing email is sent with its own reply
// address (r-<ref>@<REPLY_TO_DOMAIN>). Resend receives the reply and calls the
// webhook (src/app/api/webhooks/resend/route.ts), which lands here. A genuine
// reply stops the person's sequences, adds a "Reply to ..." task and goes on
// to the team's inbox. "No thanks" and the like are honoured automatically
// (we promise it in the emails). Out-of-office replies are logged and change
// nothing. All the manual buttons in the CRM still work.

export interface ReceivedEvent {
  email_id?: string;
  from?: string;
  to?: string[];
  cc?: string[];
  received_for?: string[];
  subject?: string;
}

interface Fetched {
  text: string | null;
  html: string | null;
  headers: Record<string, string>;
  fromHeader: string | null;
  authentication: { spf?: string; dkim?: string; dmarc?: string } | null;
}

/** Reads a received email from Resend (the webhook carries no body). */
async function fetchReceived(emailId: string): Promise<Fetched | null> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return null;
  const base = process.env.RESEND_API_BASE || "https://api.resend.com";
  const res = await fetch(`${base}/emails/receiving/${encodeURIComponent(emailId)}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) return null;
  const j = await res.json().catch(() => null);
  if (!j) return null;
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((j.headers ?? {}) as Record<string, unknown>)) headers[k.toLowerCase()] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
  return {
    text: typeof j.text === "string" ? j.text : null,
    html: typeof j.html === "string" ? j.html : null,
    headers,
    fromHeader: headers["from"] ?? null,
    authentication: j.authentication ?? null,
  };
}

/** "Alex Manager <alex@x.com>" or "alex@x.com" to a name and an address. */
export function parseAddress(raw: string): { name: string | null; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(raw);
  if (m) return { name: m[1]!.trim() || null, email: normaliseEmail(m[2]!) };
  return { name: null, email: normaliseEmail(raw) };
}

function htmlToPlain(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

/** The new text of a reply: quoted lines and everything under "On ... wrote:" or "Original message" removed. */
export function newTextOf(body: string): string {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const t = line.trim();
    if (/^on\s.+/i.test(t) && (/wrote:?$/i.test(t) || /wrote:?$/i.test((lines[i + 1] ?? "").trim()))) break;
    if (/^-{2,}\s*(original message|forwarded message)/i.test(t) || /^_{8,}$/.test(t)) break;
    if (/^from:\s.+/i.test(t) && /^(sent|date|to|subject):/i.test((lines[i + 1] ?? "").trim())) break;
    if (t.startsWith(">")) continue;
    kept.push(line);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

const OPT_OUT = /\b(unsubscribe|remove me|take me off|stop (emailing|contacting|sending|messaging)|do not (email|contact)|don'?t (email|contact)|not interested|no thanks|no thank you|not now)\b/i;

/** Out-of-office and other machine-made replies. They must not stop a sequence. */
export function isAutoReply(headers: Record<string, string>, subject: string, fromEmail: string): boolean {
  const auto = headers["auto-submitted"];
  if (auto && auto.toLowerCase() !== "no") return true;
  if (headers["x-autoreply"] || headers["x-autorespond"] || headers["x-auto-response-suppress"]) return true;
  if (/^(auto_reply|auto-reply|bulk|junk)$/i.test((headers["precedence"] ?? "").trim())) return true;
  if (/^(automatic reply|auto(matic)?[ -]?reply|autoreply|out of office|undeliverable|delivery status)/i.test(subject.trim())) return true;
  return /^(mailer-daemon|postmaster)@/i.test(fromEmail);
}

/** Opt-out wording in the subject or the first part of the new text. */
export function isOptOut(subject: string, text: string): boolean {
  return /\bunsubscribe\b/i.test(subject) || OPT_OUT.test(text.slice(0, 300));
}

type Source = "newsletter" | "automation" | "sequence";
interface Match { source: Source; email: string; contactId: string | null }

/** Finds which email a reply answers, from the reference in its address. */
async function findByRef(ref: string): Promise<Match | null> {
  const where = { tokenHash: { startsWith: ref } };
  const n = await db.newsletterRecipient.findFirst({ where, select: { email: true } });
  if (n) return { source: "newsletter", email: n.email, contactId: null };
  const a = await db.automationSend.findFirst({ where, select: { email: true } });
  if (a) return { source: "automation", email: a.email, contactId: null };
  const s = await db.sequenceSend.findFirst({ where, select: { email: true, enrollment: { select: { contactId: true } } } });
  if (s) return { source: "sequence", email: s.email, contactId: s.enrollment.contactId };
  return null;
}

const snippetOf = (t: string) => (t.length > 400 ? `${t.slice(0, 400)}…` : t);

export async function handleReceivedEmail(event: ReceivedEvent): Promise<{ status: "processed" | "duplicate" | "error"; outcome?: string; error?: string }> {
  const emailId = event.email_id;
  if (!emailId) return { status: "error", error: "no_email_id" };

  // Already handled? A retried webhook only finishes a forward that didn't go.
  const existing = await db.inboundReply.findUnique({ where: { id: emailId } });
  if (existing?.forwardedAt) return { status: "duplicate" };

  const fetched = await fetchReceived(emailId);
  if (!fetched) return { status: "error", error: "could_not_read_email" };

  const from = parseAddress(fetched.fromHeader ?? event.from ?? "");
  const subject = (event.subject ?? fetched.headers["subject"] ?? "").trim();
  const body = fetched.text?.trim() ? fetched.text : fetched.html ? htmlToPlain(fetched.html) : "";
  const fresh = newTextOf(body);
  const snippet = snippetOf(fresh);

  // Which email is this a reply to?
  const addresses = [...(event.to ?? []), ...(event.cc ?? []), ...(event.received_for ?? [])];
  const ref = addresses.map(replyRefFromAddress).find((r): r is string => Boolean(r)) ?? null;
  const match = ref ? await findByRef(ref) : null;
  const contact = match
    ? await db.crmContact.findFirst({
        where: match.contactId ? { id: match.contactId } : { email: match.email },
        select: { id: true, email: true, firstName: true, lastName: true, company: { select: { id: true, name: true } } },
      })
    : null;
  const company = contact?.company ?? null;

  // Decide what it is.
  const auth = fetched.authentication;
  const failedChecks = Boolean(auth && auth.spf === "fail" && auth.dkim === "fail" && auth.dmarc === "fail");
  let outcome: "reply" | "opt_out" | "auto_reply" | "unmatched" | "ignored";
  if (isAutoReply(fetched.headers, subject, from.email)) outcome = "auto_reply";
  else if (failedChecks) outcome = "ignored";
  else if (!match) outcome = "unmatched";
  else if (isOptOut(subject, fresh)) outcome = "opt_out";
  else outcome = "reply";

  // Actions, once only (a retry skips straight to the forward).
  if (!existing) {
    await db.inboundReply.create({
      data: { id: emailId, fromEmail: from.email, subject: subject.slice(0, 300), snippet: snippet || null, outcome, source: match?.source ?? null, contactId: contact?.id ?? null },
    });
    if (contact) {
      const who = [contact.firstName, contact.lastName].filter(Boolean).join(" ") || contact.email;
      if (outcome === "reply") {
        await db.crmContact.update({ where: { id: contact.id }, data: { repliedAt: new Date() } });
        await stopEnrollments({ contactId: contact.id }, "replied", "Replied");
        await db.crmActivity.create({ data: { contactId: contact.id, companyId: company?.id ?? null, type: "replied", body: `Reply received by email: "${snippet || "(no text)"}"` } });
        const open = await db.crmTask.findFirst({ where: { contactId: contact.id, doneAt: null, title: { startsWith: "Reply to" } }, select: { id: true } });
        if (!open) {
          await db.crmTask.create({ data: { title: `Reply to ${who}`, kind: "email", dueAt: dueFromString(londonToday()), contactId: contact.id, companyId: company?.id ?? null, notes: snippet || null } });
        }
      } else if (outcome === "opt_out") {
        await suppress(contact.email, "manual");
        await db.newsletterRecipient.updateMany({ where: { email: contact.email, status: "queued" }, data: { status: "suppressed" } });
        await db.crmContact.update({ where: { id: contact.id }, data: { repliedAt: new Date() } });
        await stopEnrollments({ contactId: contact.id }, "replied", "Asked us to stop");
        await db.crmActivity.create({ data: { contactId: contact.id, companyId: company?.id ?? null, type: "do_not_email", body: `Asked us to stop (detected from their reply): "${snippet || subject}"` } });
      } else if (outcome === "auto_reply") {
        await db.crmActivity.create({ data: { contactId: contact.id, companyId: company?.id ?? null, type: "note", body: `Automatic reply received (ignored): "${snippet.slice(0, 120) || subject}"` } });
      }
    } else if (outcome === "opt_out" && match) {
      // Not in the CRM (for example a pasted newsletter list): still honour it.
      await suppress(match.email, "manual");
      await db.newsletterRecipient.updateMany({ where: { email: match.email, status: "queued" }, data: { status: "suppressed" } });
    }
  }

  // Forward everything but machine replies to the team, so nothing is missed.
  if (outcome !== "auto_reply") {
    const to = process.env.REPLY_FORWARD_TO?.trim() || newsletterReplyTo();
    const label = ({
      reply: "A reply. Their sequence (if any) has been stopped and a task added in the CRM.",
      opt_out: "They asked us to stop. They've been added to the do-not-email list and removed from any sequence.",
      unmatched: "Couldn't tell which email this was a reply to, so nothing was changed.",
      ignored: "This failed its sender checks (it may not be from who it says), so nothing was changed. Be careful with it.",
    } as const)[outcome];
    const crmLink = contact ? `${getSiteUrl()}/admin/crm/contacts/${contact.id}` : null;
    const name = from.name ?? from.email;
    const forwardText = [`${label}`, ``, `From: ${from.name ? `${from.name} <${from.email}>` : from.email}`, `Subject: ${subject}`, ...(company ? [`Company: ${company.name}`] : []), ...(crmLink ? [`In the CRM: ${crmLink}`] : []), `-----`, body.slice(0, 20000)].join("\n");
    const forwardHtml = `<p style="font-family:Arial,sans-serif;font-size:14px;color:#3a423e;"><strong>${escapeHtml(label)}</strong></p>
<p style="font-family:Arial,sans-serif;font-size:13px;color:#3a423e;">From: ${escapeHtml(from.name ? `${from.name} <${from.email}>` : from.email)}<br>Subject: ${escapeHtml(subject)}${company ? `<br>Company: ${escapeHtml(company.name)}` : ""}${crmLink ? `<br><a href="${crmLink}">Open in the CRM</a>` : ""}</p>
<hr><pre style="font-family:Arial,sans-serif;font-size:14px;white-space:pre-wrap;color:#1f2623;">${escapeHtml(body.slice(0, 20000))}</pre>`;
    const sent = await sendEmail({
      to: [to], from: newsletterFrom(), replyTo: from.email,
      subject: `Reply from ${name}${company ? ` (${company.name})` : ""}: ${subject}`.slice(0, 200),
      text: forwardText, html: forwardHtml,
    });
    if (!sent.ok) return { status: "error", outcome, error: `forward_failed: ${sent.error}` };
    await db.inboundReply.update({ where: { id: emailId }, data: { forwardedAt: new Date() } });
  } else {
    await db.inboundReply.update({ where: { id: emailId }, data: { forwardedAt: new Date(), note: "Automatic reply: not forwarded" } });
  }
  return { status: "processed", outcome };
}
