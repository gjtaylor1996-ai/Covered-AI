// Minimal transactional email sender over the Resend HTTP API (no extra
// dependency). Configure with:
//   RESEND_API_KEY   from https://resend.com/api-keys
//   EMAIL_FROM       e.g. "Covered <hello@yourdomain.co.uk>". Until a domain is
//                    verified in Resend, leave it unset: the sender then defaults
//                    to Resend's test address, which can only email the Resend
//                    account owner's own address.
// Never log the key or message bodies.

export function isEmailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export interface EmailMessage {
  to: string[];
  subject: string;
  html: string;
  text: string;
  from?: string;
  replyTo?: string;
  headers?: Record<string, string>;
}

// RESEND_API_BASE is a test-only override so a local mock server can stand in.
const apiBase = () => process.env.RESEND_API_BASE || "https://api.resend.com";

function toResend(m: EmailMessage) {
  return {
    from: m.from || process.env.EMAIL_FROM || "Covered <onboarding@resend.dev>",
    to: m.to,
    subject: m.subject,
    html: m.html,
    text: m.text,
    ...(m.replyTo ? { reply_to: m.replyTo } : {}),
    ...(m.headers ? { headers: m.headers } : {}),
  };
}

export async function sendEmail(params: EmailMessage): Promise<{ ok: true; id?: string } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "email_not_configured" };
  try {
    const res = await fetch(`${apiBase()}/emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(toResend(params)),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, id: typeof body.id === "string" ? body.id : undefined };
    return { ok: false, error: typeof body.message === "string" ? body.message : `send_failed_${res.status}` };
  } catch {
    return { ok: false, error: "send_failed_network" };
  }
}

/**
 * Sends up to 100 separate emails in one Resend API call. All or nothing:
 * Resend rejects the whole batch if any message is invalid. On success the
 * ids come back in the same order as the messages.
 */
export async function sendEmailBatch(
  messages: EmailMessage[]
): Promise<{ ok: true; ids: (string | undefined)[] } | { ok: false; error: string }> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { ok: false, error: "email_not_configured" };
  if (messages.length === 0) return { ok: true, ids: [] };
  try {
    const res = await fetch(`${apiBase()}/emails/batch`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(messages.map(toResend)),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: typeof body.message === "string" ? body.message : `send_failed_${res.status}` };
    const data: { id?: string }[] = Array.isArray(body.data) ? body.data : [];
    return { ok: true, ids: messages.map((_, i) => data[i]?.id) };
  } catch {
    return { ok: false, error: "send_failed_network" };
  }
}
