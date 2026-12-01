import { createHash, randomBytes } from "crypto";
import { CONTACT_EMAIL } from "@/lib/contact";

// Worker references: a cold-start aid, never an input to the Reliability
// Score. See the WorkerReference model in prisma/schema.prisma.

/** A referee link stops working after this many days. */
export const REFERENCE_LINK_TTL_DAYS = 14;
/** A worker can have at most this many references waiting at once. */
export const MAX_OPEN_REFERENCES = 3;
/** And can request at most this many in total, to stop the queue being flooded. */
export const MAX_REFERENCES_PER_WORKER = 6;

export function newReferenceToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashReferenceToken(token) };
}

export function hashReferenceToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** First name only: all a referee needs, and all we show them. */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? "";
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The email Covered sends a referee, when email is set up. */
export function buildReferenceEmail(p: {
  link: string;
  refereeName: string;
  workerName: string;
  businessName: string;
}) {
  const worker = firstName(p.workerName);
  const subject = `Quick reference for ${worker}?`;
  const text = [
    `Hi ${p.refereeName},`,
    "",
    `${p.workerName} has named you as someone they worked for at ${p.businessName}, and asked if you'd give them a quick reference on Covered, a hospitality staffing platform in London.`,
    "",
    "It's one question (did they turn up reliably?) and takes under a minute:",
    p.link,
    "",
    `The link expires in ${REFERENCE_LINK_TTL_DAYS} days. ${worker} won't see your answer, and venues on Covered only see whether a reference was given, never your name, your business or what you said.`,
    "",
    "If you don't know this person or would rather not answer, you can ignore this email.",
    `Questions? Email ${CONTACT_EMAIL}.`,
    "",
    "Thanks,",
    "Covered",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#e7e1ce;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="width:520px;max-width:100%;background:#fbf9f2;border-radius:10px;">
<tr><td style="background:#1f2623;border-radius:10px 10px 0 0;padding:20px 24px;color:#e7e1ce;font-size:20px;font-weight:700;letter-spacing:3px;">COVERED</td></tr>
<tr><td style="padding:24px;color:#3a423e;font-size:15px;line-height:24px;">
<p style="margin:0 0 14px;">Hi ${escapeHtml(p.refereeName)},</p>
<p style="margin:0 0 14px;">${escapeHtml(p.workerName)} has named you as someone they worked for at ${escapeHtml(p.businessName)}, and asked if you'd give them a quick reference on Covered, a hospitality staffing platform in London.</p>
<p style="margin:0 0 20px;">It's one question (did they turn up reliably?) and takes under a minute.</p>
<a href="${p.link}" style="display:inline-block;background:#e19a33;color:#1f2623;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:6px;font-size:15px;">Give a reference</a>
<p style="margin:20px 0 0;font-size:13px;color:#6b7a79;">${escapeHtml(worker)} won't see your answer. Venues on Covered only see whether a reference was given, never your name, your business or what you said. The link expires in ${REFERENCE_LINK_TTL_DAYS} days.</p>
<p style="margin:12px 0 0;font-size:13px;color:#6b7a79;">If you don't know this person or would rather not answer, you can ignore this email. Questions? Email <a href="mailto:${CONTACT_EMAIL}" style="color:#6b7a79;">${CONTACT_EMAIL}</a>.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
