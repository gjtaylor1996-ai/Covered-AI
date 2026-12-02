import { createHmac, timingSafeEqual } from "crypto";

/**
 * Checks a Svix-signed webhook (which is how Resend signs its webhooks) against
 * one or more signing secrets. True if any secret produced the signature.
 * Rejects anything more than five minutes old.
 */
export function verifySvix(
  secrets: string[],
  headers: { id: string; timestamp: string; signature: string },
  body: string
): boolean {
  const ts = Number.parseInt(headers.timestamp, 10);
  if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 5 * 60) return false;
  return secrets.some((secret) => {
    const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
    const expected = createHmac("sha256", key).update(`${headers.id}.${headers.timestamp}.${body}`).digest();
    return headers.signature.split(" ").some((part) => {
      const [version, sig] = part.split(",");
      if (version !== "v1" || !sig) return false;
      const got = Buffer.from(sig, "base64");
      return got.length === expected.length && timingSafeEqual(got, expected);
    });
  });
}

/** The webhook signing secrets that are set: one for all events, and optionally a separate one for inbound email. */
export function webhookSecrets(): string[] {
  return [process.env.RESEND_WEBHOOK_SECRET, process.env.RESEND_INBOUND_WEBHOOK_SECRET].filter((s): s is string => Boolean(s?.trim()));
}
