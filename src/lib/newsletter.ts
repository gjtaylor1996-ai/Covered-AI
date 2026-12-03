import { createHash, randomBytes } from "crypto";
import { db } from "@/lib/db";
import { isEmailConfigured, sendEmailBatch, type EmailMessage } from "@/lib/email";
import { getSiteUrl } from "@/lib/site-url";
import { CONTACT_EMAIL } from "@/lib/contact";
import { countClickers, splitClicks } from "@/lib/click-filter";

// Venue newsletters, sent from the app through Resend (admin only).
//
// A template is ordinary email HTML with these placeholders:
//   {{venue_greeting}}        "Hi team at <venue>," or "Hi there,"
//   {{first_line_paragraph}}  the venue's outreach first line as a <p>, or nothing
//   {{unsubscribe_url}}       required: the recipient's unsubscribe page
//   {{postal_address}}        NEWSLETTER_POSTAL_ADDRESS, if set
// Every http(s) link is rewritten to a click-tracking redirect, and a 1x1
// open-tracking image is added. Opens are approximate: Apple Mail preloads
// images, and some mail scanners follow links, so treat both as indicators.

export const REQUIRED_PLACEHOLDER = "{{unsubscribe_url}}";
/** Free Resend accounts can send 100 emails a day. Override with NEWSLETTER_DAILY_LIMIT. */
export function dailyLimit(): number {
  const n = Number.parseInt(process.env.NEWSLETTER_DAILY_LIMIT ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 100;
}
/** Emails per "send next batch" click; Resend's batch API takes up to 100. */
const MAX_PER_BATCH = 50;

export function newsletterFrom(): string | undefined {
  return process.env.NEWSLETTER_FROM || process.env.EMAIL_FROM || undefined;
}
export function newsletterReplyTo(): string {
  return process.env.NEWSLETTER_REPLY_TO || CONTACT_EMAIL;
}

/**
 * The domain replies are received on through Resend's inbound email, for
 * example reply.coveredhouse.co.uk. Unset means replies go to the info@ inbox
 * as before and are not detected automatically.
 */
export function replyDomain(): string | null {
  const d = process.env.REPLY_TO_DOMAIN?.trim().toLowerCase();
  return d || null;
}

/**
 * Each email gets its own reply address, r-<32 hex>@<domain>, so a reply says
 * exactly which email it answers. The 32 hex are the start of the SHA-256 of
 * the email's tracking token: all lower case (mail systems often lower-case
 * addresses) and not reversible to the token.
 */
export function replyAddressFor(token: string): string | null {
  const d = replyDomain();
  return d ? `r-${hashToken(token).slice(0, 32)}@${d}` : null;
}

/** The reference inside one of our reply addresses, or null if it isn't one. */
export function replyRefFromAddress(address: string): string | null {
  const d = replyDomain();
  const m = /^<?(?:[^<]*<)?\s*r-([0-9a-f]{32})@([^>\s]+)>?\s*$/i.exec(address.trim());
  return m && d && m[2]!.toLowerCase() === d ? m[1]!.toLowerCase() : null;
}

/** Where replies to this email go: its own address if replies are received by the app, otherwise the info@ inbox. */
export function replyToFor(token: string): string {
  return replyAddressFor(token) ?? newsletterReplyTo();
}
/** Sending needs Resend and a real sender on a verified domain. */
export function isNewsletterSendingConfigured(): boolean {
  return isEmailConfigured() && Boolean(newsletterFrom());
}

export function newToken(): { token: string; tokenHash: string } {
  const token = randomBytes(24).toString("base64url");
  return { token, tokenHash: hashToken(token) };
}
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number.parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

const stripComments = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "");

const HREF_RE = /href\s*=\s*"(https?:\/\/[^"]+)"/gi;

/** The template's distinct http(s) links, in order of first appearance. */
export function extractLinks(html: string): string[] {
  const links: string[] = [];
  for (const m of html.matchAll(HREF_RE)) {
    const url = decodeEntities(m[1] ?? "");
    if (!links.includes(url)) links.push(url);
  }
  return links;
}

/** Problems that would stop a template being used. */
export function validateTemplate(html: string): string[] {
  const problems: string[] = [];
  // Comments don't reach the reader, so they don't count either way.
  const body = stripComments(html);
  if (!body.includes(`href="${REQUIRED_PLACEHOLDER}"`)) {
    problems.push('The template must have an unsubscribe link: href="{{unsubscribe_url}}" (UK law requires a working unsubscribe).');
  }
  if (/\{\{\s*(company|contact|site_settings)\./.test(body) || /\{\{\s*unsubscribe_link\s*\}\}/.test(body) || /\{%/.test(body)) {
    problems.push(
      "The template still has HubSpot tags such as {{ company.name }} or {% if %}. Use {{venue_greeting}}, {{first_line_paragraph}} and {{postal_address}} instead."
    );
  }
  return problems;
}

export interface RecipientFields {
  venueName: string | null;
  firstLine: string | null;
  /** Workers only: their first name. */
  firstName?: string | null;
}

/** "Hi Sam," for a worker, "Hi team at X," for a venue, otherwise "Hi there,". */
export function greetingFor(r: RecipientFields): string {
  if (r.firstName?.trim()) return `Hi ${r.firstName.trim()},`;
  if (r.venueName?.trim()) return `Hi team at ${r.venueName.trim()},`;
  return "Hi there,";
}

/**
 * Builds one recipient's email from a template (newsletter or automation).
 * With a token, links are tracked and the unsubscribe link is theirs;
 * without one (a test send or preview) links go straight to their
 * destinations and unsubscribe points at a harmless test page.
 */
export function renderEmail(
  template: { html: string; links: string[] },
  r: RecipientFields,
  token: string | null
): { html: string; text: string; unsubscribeUrl: string; oneClickUrl: string | null } {
  const site = getSiteUrl();
  const unsubscribeUrl = token ? `${site}/unsubscribe?t=${token}` : `${site}/unsubscribe?t=test`;
  const greeting = escapeHtml(greetingFor(r));
  const firstLine = r.firstLine?.trim()
    ? `<p style="margin:0 0 16px 0;">${escapeHtml(r.firstLine.trim())}</p>`
    : "";
  const address = process.env.NEWSLETTER_POSTAL_ADDRESS?.trim() ?? "";

  let html = stripComments(template.html)
    .split("{{greeting}}").join(greeting)
    .split("{{venue_greeting}}").join(greeting)
    .split("{{first_name}}").join(escapeHtml(r.firstName?.trim() || "there"))
    .split("{{venue_name}}").join(escapeHtml(r.venueName?.trim() || "your venue"))
    .split("{{first_line_paragraph}}").join(firstLine)
    .split("{{postal_address}}").join(escapeHtml(address))
    .split("{{unsubscribe_url}}").join(escapeHtml(unsubscribeUrl));

  if (token) {
    html = html.replace(HREF_RE, (whole, raw: string) => {
      const i = template.links.indexOf(decodeEntities(raw));
      return i === -1 ? whole : `href="${site}/api/nl/c/${token}/${i}"`;
    });
    const pixel = `<img src="${site}/api/nl/o/${token}" width="1" height="1" alt="" style="display:block;width:1px;height:1px;border:0;">`;
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${pixel}</body>`) : html + pixel;
  }

  return {
    html,
    text: htmlToText(html, unsubscribeUrl),
    unsubscribeUrl,
    oneClickUrl: token ? `${site}/api/nl/unsubscribe/${token}` : null,
  };
}

/** Kept for the newsletter code paths. */
export function renderNewsletter(campaign: { html: string; subject: string; links: string[] }, r: RecipientFields, token: string | null) {
  return renderEmail(campaign, r, token);
}

/** The List-Unsubscribe headers every marketing email carries (RFC 8058 one-click). */
export function unsubscribeHeaders(oneClickUrl: string | null, replyTo?: string): Record<string, string> | undefined {
  if (!oneClickUrl) return undefined;
  return {
    "List-Unsubscribe": `<${oneClickUrl}>, <mailto:${replyTo ?? newsletterReplyTo()}?subject=unsubscribe>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  };
}

/** A readable plain-text part, which helps deliverability. */
export function htmlToText(html: string, unsubscribeUrl: string): string {
  const body = html
    .replace(/<head[\s\S]*?<\/head>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<div[^>]*display:\s*none[^>]*>[\s\S]*?<\/div>/gi, "")
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, "").trim();
      if (!text || href.startsWith("mailto:")) return text;
      return `${text} (${decodeEntities(href)})`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h\d|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&middot;/g, "·")
    .replace(/&rarr;/g, "→")
    .replace(/&#?\w+;/g, (e) => decodeEntities(e));
  const lines = body.split("\n").map((l) => l.replace(/\s+/g, " ").trim());
  const out: string[] = [];
  for (const l of lines) if (l || out[out.length - 1]) out.push(l);
  const text = out.join("\n").trim();
  return text.includes(unsubscribeUrl) ? text : `${text}\n\nUnsubscribe: ${unsubscribeUrl}`;
}

export function normaliseEmail(e: string): string {
  return e.trim().toLowerCase();
}

export async function suppress(email: string, reason: string, campaignId?: string | null) {
  const e = normaliseEmail(email);
  await db.emailSuppression.upsert({
    where: { email: e },
    create: { email: e, reason, campaignId: campaignId ?? null },
    update: {},
  });
}

// ---- Recipients from HubSpot ------------------------------------------------

async function hubspot(path: string, init?: { method?: string; body?: unknown }) {
  const token = process.env.HUBSPOT_ACCESS_TOKEN;
  if (!token) throw new Error("hubspot_not_configured");
  const res = await fetch(`${process.env.HUBSPOT_API_BASE || "https://api.hubapi.com"}${path}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`hubspot_${res.status}: ${data?.message ?? ""}`.slice(0, 200));
  return data;
}

/**
 * Reads a HubSpot contact list: each member's email, plus the name and
 * outreach first line of the company (venue) the contact is linked to.
 */
export async function fetchHubspotListRecipients(listId: string) {
  const ids: string[] = [];
  let after: string | undefined;
  do {
    const page = await hubspot(`/crm/v3/lists/${encodeURIComponent(listId)}/memberships?limit=250${after ? `&after=${after}` : ""}`);
    for (const r of page.results ?? []) ids.push(String(r.recordId));
    after = page.paging?.next?.after;
  } while (after);

  const contacts = new Map<string, string>(); // contactId -> email
  const companyOf = new Map<string, string>(); // contactId -> companyId
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const read = await hubspot("/crm/v3/objects/contacts/batch/read", {
      method: "POST",
      body: { inputs: chunk.map((id) => ({ id })), properties: ["email"] },
    });
    for (const c of read.results ?? []) if (c.properties?.email) contacts.set(String(c.id), c.properties.email);
    const assoc = await hubspot("/crm/v4/associations/contacts/companies/batch/read", {
      method: "POST",
      body: { inputs: chunk.map((id) => ({ id })) },
    });
    for (const a of assoc.results ?? []) {
      const to = a.to?.[0]?.toObjectId;
      if (to) companyOf.set(String(a.from.id), String(to));
    }
  }

  const companyIds = [...new Set(companyOf.values())];
  const companies = new Map<string, { name: string | null; firstLine: string | null }>();
  for (let i = 0; i < companyIds.length; i += 100) {
    const read = await hubspot("/crm/v3/objects/companies/batch/read", {
      method: "POST",
      body: { inputs: companyIds.slice(i, i + 100).map((id) => ({ id })), properties: ["name", "covered_first_line"] },
    });
    for (const c of read.results ?? []) {
      companies.set(String(c.id), { name: c.properties?.name ?? null, firstLine: c.properties?.covered_first_line ?? null });
    }
  }

  return [...contacts.entries()].map(([contactId, email]) => {
    const co = companies.get(companyOf.get(contactId) ?? "");
    return { email, hubspotContactId: contactId, venueName: co?.name ?? null, firstLine: co?.firstLine ?? null };
  });
}

/** Adds recipients to a draft or sending campaign. Duplicates are skipped. */
export async function addRecipients(
  campaignId: string,
  rows: { email: string; venueName?: string | null; firstLine?: string | null; hubspotContactId?: string | null }[]
) {
  const valid = rows
    .map((r) => ({ ...r, email: normaliseEmail(r.email) }))
    .filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email));
  const suppressed = new Set(
    (await db.emailSuppression.findMany({ where: { email: { in: valid.map((r) => r.email) } }, select: { email: true } })).map(
      (s) => s.email
    )
  );
  const result = await db.newsletterRecipient.createMany({
    data: valid.map((r) => ({
      campaignId,
      email: r.email,
      venueName: r.venueName?.trim() || null,
      firstLine: r.firstLine?.trim() || null,
      hubspotContactId: r.hubspotContactId ?? null,
      status: suppressed.has(r.email) ? ("suppressed" as const) : ("queued" as const),
    })),
    skipDuplicates: true,
  });
  return { added: result.count, invalid: rows.length - valid.length, alreadySuppressed: suppressed.size };
}

// ---- Sending -----------------------------------------------------------------

/** How many more newsletter emails can go out in the rolling last 24 hours. */
export async function remainingToday(): Promise<number> {
  // Newsletters and automations share one daily allowance.
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [newsletters, automations, sequences] = await Promise.all([
    db.newsletterRecipient.count({ where: { sentAt: { gt: since } } }),
    db.automationSend.count({ where: { sentAt: { gt: since } } }),
    db.sequenceSend.count({ where: { sentAt: { gt: since } } }),
  ]);
  return Math.max(0, dailyLimit() - newsletters - automations - sequences);
}

/**
 * Sends the next batch of queued recipients, within the daily limit.
 * Recipients are claimed (queued -> sending) before anything is sent, so two
 * clicks at once can't email the same person twice.
 */
export async function sendNextBatch(campaignId: string) {
  if (!isNewsletterSendingConfigured()) return { error: "sending_not_configured" as const };
  const campaign = await db.newsletterCampaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return { error: "not_found" as const };

  const allowance = Math.min(MAX_PER_BATCH, await remainingToday());
  if (allowance === 0) return { error: "daily_limit_reached" as const };

  // Anyone suppressed since import is skipped now.
  const queued = await db.newsletterRecipient.findMany({
    where: { campaignId, status: "queued" },
    orderBy: { createdAt: "asc" },
    take: allowance,
  });
  const suppressedNow = new Set(
    (await db.emailSuppression.findMany({ where: { email: { in: queued.map((q) => q.email) } }, select: { email: true } })).map(
      (s) => s.email
    )
  );
  if (suppressedNow.size) {
    await db.newsletterRecipient.updateMany({
      where: { campaignId, status: "queued", email: { in: [...suppressedNow] } },
      data: { status: "suppressed" },
    });
  }
  const toSend = queued.filter((q) => !suppressedNow.has(q.email));
  if (toSend.length === 0) {
    await finishIfDone(campaignId);
    return { sent: 0, failed: 0, skipped: suppressedNow.size };
  }

  const claimed = await db.newsletterRecipient.updateMany({
    where: { id: { in: toSend.map((r) => r.id) }, status: "queued" },
    data: { status: "sending" },
  });
  if (claimed.count !== toSend.length) {
    // Another batch claimed some of these first: release ours and let the admin retry.
    await db.newsletterRecipient.updateMany({ where: { id: { in: toSend.map((r) => r.id) }, status: "sending" }, data: { status: "queued" } });
    return { error: "busy" as const };
  }

  const links = campaign.links as string[];
  const tokens = toSend.map(() => newToken());
  const tokenAt = (i: number) => tokens[i]!;
  const messages: EmailMessage[] = toSend.map((r, i) => {
    const out = renderNewsletter({ html: campaign.html, subject: campaign.subject, links }, r, tokenAt(i).token);
    return {
      to: [r.email],
      subject: campaign.subject,
      html: out.html,
      text: out.text,
      from: newsletterFrom(),
      replyTo: replyToFor(tokenAt(i).token),
      headers: unsubscribeHeaders(out.oneClickUrl, replyToFor(tokenAt(i).token)),
    };
  });

  // Store the token hashes first, so tracking works the moment an email lands.
  await db.$transaction(toSend.map((r, i) => db.newsletterRecipient.update({ where: { id: r.id }, data: { tokenHash: tokenAt(i).tokenHash } })));

  const result = await sendEmailBatch(messages);
  const now = new Date();
  if (!result.ok) {
    await db.newsletterRecipient.updateMany({
      where: { id: { in: toSend.map((r) => r.id) } },
      data: { status: "failed", error: result.error.slice(0, 300) },
    });
    return { sent: 0, failed: toSend.length, skipped: suppressedNow.size, error: result.error };
  }
  await db.$transaction(
    toSend.map((r, i) =>
      db.newsletterRecipient.update({ where: { id: r.id }, data: { status: "sent", sentAt: now, resendId: result.ids[i] ?? null, error: null } })
    )
  );
  await db.newsletterCampaign.update({
    where: { id: campaignId },
    data: { status: "sending", ...(campaign.firstSentAt ? {} : { firstSentAt: now }) },
  });
  await finishIfDone(campaignId);
  return { sent: toSend.length, failed: 0, skipped: suppressedNow.size };
}

async function finishIfDone(campaignId: string) {
  const left = await db.newsletterRecipient.count({ where: { campaignId, status: { in: ["queued", "sending"] } } });
  const any = await db.newsletterRecipient.count({ where: { campaignId, status: "sent" } });
  if (left === 0 && any > 0) await db.newsletterCampaign.update({ where: { id: campaignId }, data: { status: "sent" } });
}

/** Failed recipients go back in the queue (for example after fixing the sender). */
export async function retryFailed(campaignId: string) {
  const r = await db.newsletterRecipient.updateMany({
    where: { campaignId, status: "failed" },
    data: { status: "queued", error: null, tokenHash: null },
  });
  return r.count;
}

// ---- Analytics -----------------------------------------------------------------

export async function campaignStats(campaignId: string) {
  const [byStatus, opened, clickedRows, unsubscribed] = await Promise.all([
    db.newsletterRecipient.groupBy({ by: ["status"], where: { campaignId }, _count: true }),
    db.newsletterRecipient.count({ where: { campaignId, firstOpenedAt: { not: null } } }),
    db.newsletterRecipient.findMany({ where: { campaignId, firstClickedAt: { not: null } }, select: { sentAt: true, clicks: { select: { linkIndex: true, createdAt: true } } } }),
    db.newsletterRecipient.count({ where: { campaignId, unsubscribedAt: { not: null } } }),
  ]);
  const count = (s: string) => byStatus.find((b) => b.status === s)?._count ?? 0;
  const { clicked, automaticOnly } = countClickers(clickedRows);
  // "sent" here means delivered (not bounced); rates are out of delivered emails.
  const attempted = count("sent") + count("bounced");
  const sent = count("sent");
  const rate = (n: number) => (sent ? Math.round((n / sent) * 1000) / 10 : 0);
  return {
    total: byStatus.reduce((a, b) => a + b._count, 0),
    queued: count("queued"),
    sending: count("sending"),
    sent,
    failed: count("failed"),
    suppressed: count("suppressed"),
    bounced: count("bounced"),
    attempted,
    opened,
    clicked,
    automaticOnly,
    unsubscribed,
    openRate: rate(opened),
    clickRate: rate(clicked),
    unsubscribeRate: rate(unsubscribed),
  };
}

export async function linkStats(campaignId: string, links: string[]) {
  const rows = await db.newsletterRecipient.findMany({
    where: { campaignId, firstClickedAt: { not: null } },
    select: { sentAt: true, clicks: { select: { linkIndex: true, createdAt: true } } },
  });
  const split = rows.map((r) => splitClicks(r.sentAt, r.clicks));
  return links.map((url, i) => ({
    index: i,
    url,
    // "clicks" and "uniqueClicks" count likely real clicks only.
    clicks: split.reduce((n, s) => n + s.real.filter((c) => c.linkIndex === i).length, 0),
    uniqueClicks: split.filter((s) => s.real.some((c) => c.linkIndex === i)).length,
    automaticClicks: split.reduce((n, s) => n + s.automatic.filter((c) => c.linkIndex === i).length, 0),
  }));
}
