"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CrmNav, WIDE, fmtDate } from "../crm-ui";

interface Reply {
  id: string; receivedAt: string; fromEmail: string; subject: string; snippet: string | null;
  outcome: "reply" | "opt_out" | "auto_reply" | "unmatched" | "ignored"; source: string | null;
  contact: { id: string; name: string; company: { id: string; name: string } | null } | null;
}
interface Data {
  setup: { replyDomain: string | null; webhookConfigured: boolean; sendingConfigured: boolean; forwardTo: string };
  replies: Reply[];
}

const OUTCOME: Record<Reply["outcome"], { label: string; tone: string; help: string }> = {
  reply: { label: "reply", tone: "confirmed", help: "Sequence stopped, task added" },
  opt_out: { label: "asked to stop", tone: "rejected", help: "Added to the do-not-email list" },
  auto_reply: { label: "auto-reply", tone: "pending", help: "Out of office: nothing changed" },
  unmatched: { label: "unmatched", tone: "pending", help: "Forwarded; nothing changed" },
  ignored: { label: "failed checks", tone: "rejected", help: "Forwarded with a warning; nothing changed" },
};

export default function RepliesPage() {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/crm/replies");
      if (!res.ok) return setError("Could not load — are you logged in as an admin?");
      setD(await res.json());
    })();
  }, []);

  const s = d?.setup;
  const ready = Boolean(s?.replyDomain && s.webhookConfigured && s.sendingConfigured);
  const step = (ok: boolean, text: React.ReactNode) => (
    <div style={{ display: "flex", gap: "8px", fontSize: "13px", padding: "3px 0" }}>
      <span style={{ color: ok ? "var(--green)" : "var(--red-deep)", width: "16px" }}>{ok ? "✓" : "✕"}</span>
      <span>{text}</span>
    </div>
  );

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <h1 style={{ fontSize: "22px", margin: "0 0 6px" }}>Replies</h1>
        <p className="text-muted why-box" style={{ marginTop: 0 }}>
          When someone replies to a newsletter, automated email or sequence email, the app picks it up. A genuine reply stops that person&apos;s
          sequences, adds a &quot;Reply to…&quot; task and is passed on to {s?.forwardTo ?? "your inbox"}. &quot;No thanks&quot;, &quot;not now&quot; and
          &quot;unsubscribe&quot; are honoured automatically, as the emails promise. Out-of-office replies are logged and change nothing.
        </p>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {!d ? (
          !error && <p className="text-muted">Loading…</p>
        ) : (
          <>
            <div className="card">
              <div style={{ fontWeight: 600, fontSize: "14px", marginBottom: "6px" }}>{ready ? "Automatic reply detection is on" : "Automatic reply detection is off"}</div>
              {step(Boolean(s!.sendingConfigured), "Sending is set up (RESEND_API_KEY and NEWSLETTER_FROM)")}
              {step(Boolean(s!.replyDomain), s!.replyDomain ? <>Replies go to <strong>{s!.replyDomain}</strong> (REPLY_TO_DOMAIN)</> : "REPLY_TO_DOMAIN is not set: replies still go to your inbox and aren't detected")}
              {step(s!.webhookConfigured, "The Resend webhook secret is set (RESEND_WEBHOOK_SECRET), and the webhook includes email.received")}
              {!ready && <p className="text-muted" style={{ fontSize: "12px", margin: "8px 0 0" }}>Until all three are done, use &quot;Mark as replied&quot; on a contact by hand.</p>}
            </div>

            <div className="section-title">Received ({d.replies.length})</div>
            {d.replies.length === 0 ? (
              <p className="text-muted" style={{ fontSize: "13px" }}>No replies received yet.</p>
            ) : (
              <div className="card">
                {d.replies.map((r, i) => (
                  <div key={r.id} style={{ padding: "10px 0", borderTop: i ? "1px solid rgba(31,38,35,0.08)" : undefined }}>
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", fontSize: "13.5px" }}>
                      <strong>{r.contact ? <Link href={`/admin/crm/contacts/${r.contact.id}`}>{r.contact.name}</Link> : r.fromEmail}</strong>
                      {r.contact?.company && <Link href={`/admin/crm/companies/${r.contact.company.id}`} className="text-muted">{r.contact.company.name}</Link>}
                      <span className={`badge ${OUTCOME[r.outcome].tone}`} style={{ marginTop: 0 }}>{OUTCOME[r.outcome].label}</span>
                    </div>
                    <div className="text-muted" style={{ fontSize: "12px", marginTop: "2px" }}>Re: {r.subject} · {fmtDate(r.receivedAt)}{r.source ? ` · ${r.source} email` : ""} · {OUTCOME[r.outcome].help}</div>
                    {r.snippet && <div style={{ fontSize: "13px", marginTop: "4px", whiteSpace: "pre-wrap" }}>{r.snippet}</div>}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
