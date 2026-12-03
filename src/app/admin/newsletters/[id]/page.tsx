"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { AUTO_SECONDS, BURST_LINKS, BURST_SECONDS } from "@/lib/click-filter";

interface Stats {
  total: number; queued: number; sending: number; sent: number; attempted: number; failed: number; suppressed: number; bounced: number;
  opened: number; openedAutomaticOnly: number; clicked: number; automaticOnly: number; unsubscribed: number; openRate: number; clickRate: number; unsubscribeRate: number;
}
interface LinkStat { index: number; url: string; clicks: number; uniqueClicks: number; automaticClicks: number }
interface Recipient {
  id: string; email: string; venueName: string | null; status: string; error: string | null; sentAt: string | null;
  firstOpenedAt: string | null; openCount: number; automaticOpenOnly: boolean; firstClickedAt: string | null; clickCount: number; automaticClicks: number; unsubscribedAt: string | null;
}
interface Detail {
  campaign: { id: string; name: string; subject: string; status: string; createdAt: string; firstSentAt: string | null };
  stats: Stats;
  links: LinkStat[];
  recipients: Recipient[];
  preview: string;
  crmLists: { id: string; name: string }[];
  sending: { configured: boolean; remainingToday: number };
}

const RECIPIENT_BADGE: Record<string, string> = {
  queued: "pending", sending: "pending", sent: "confirmed", failed: "rejected", suppressed: "rejected", bounced: "rejected",
};
const ERRORS: Record<string, string> = {
  needs_ops_manager: "Only an ops manager or super admin can do that.",
  sending_not_configured: "Sending isn't set up yet: add RESEND_API_KEY and NEWSLETTER_FROM in Vercel.",
  daily_limit_reached: "Today's sending limit is used up. Send the next batch tomorrow.",
  busy: "Another batch is sending right now. Try again in a moment.",
  hubspot_not_configured: "HUBSPOT_ACCESS_TOKEN isn't set, so HubSpot lists can't be read.",
  hubspot_error: "HubSpot didn't return that list. Check the list ID.",
  already_sent: "This newsletter has already been sent.",
};

/** "signup?role=venue · hero button": the page, plus where the link sits in the email (its utm_content). */
function linkLabel(url: string): string {
  try {
    const u = new URL(url);
    const where = u.searchParams.get("utm_content");
    [...u.searchParams.keys()].filter((k) => k.startsWith("utm_")).forEach((k) => u.searchParams.delete(k));
    const page = `${u.host}${u.pathname}${u.search}`.replace(/\/$/, "");
    return where ? `${page} · ${where.replace(/-/g, " ")}` : page;
  } catch {
    return url;
  }
}

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

export default function AdminNewsletterPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [listId, setListId] = useState("");
  const [crmListId, setCrmListId] = useState("");
  const [paste, setPaste] = useState("");
  const [testEmail, setTestEmail] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [filter, setFilter] = useState<"all" | "opened" | "clicked" | "unsubscribed" | "problems">("all");

  async function load() {
    const res = await fetch(`/api/admin/newsletters/${params.id}`);
    if (!res.ok) {
      setError(res.status === 404 ? "Newsletter not found." : "Could not load — are you logged in as an admin?");
      return;
    }
    setD(await res.json());
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  async function call(path: string, body: unknown, ok: (b: Record<string, unknown>) => string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    const res = await fetch(`/api/admin/newsletters/${params.id}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) setError(ERRORS[b.error] ?? `Something went wrong${b.detail ? `: ${b.detail}` : "."}`);
    else setNotice(ok(b));
    await load();
  }

  async function remove() {
    if (!d || !window.confirm(`Delete the draft "${d.campaign.name}"? This can't be undone.`)) return;
    const res = await fetch(`/api/admin/newsletters/${params.id}`, { method: "DELETE" });
    if (res.ok) router.push("/admin/newsletters");
    else setError("Could not delete it.");
  }

  if (error && !d) return <div className="page"><div className="content"><p className="mono text-error">{error}</p></div></div>;
  if (!d) return <div className="page"><div className="content"><p className="text-muted">Loading…</p></div></div>;

  const s = d.stats;
  const shown = d.recipients.filter((r) =>
    filter === "opened" ? r.firstOpenedAt : filter === "clicked" ? r.firstClickedAt : filter === "unsubscribed" ? r.unsubscribedAt
      : filter === "problems" ? ["failed", "bounced", "suppressed"].includes(r.status) : true
  );
  const canSend = s.queued > 0 && d.sending.configured && d.sending.remainingToday > 0;

  return (
    <div className="page">
      <AppHeader links={[{ href: "/admin", label: "Admin" }, { href: "/admin/marketing", label: "Marketing" }, { href: "/admin/newsletters", label: "Newsletters" }]} />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: "22px", margin: 0 }}>{d.campaign.name}</h1>
            <p className="text-muted" style={{ fontSize: "13px", margin: "4px 0 0" }}>Subject: {d.campaign.subject}</p>
          </div>
          <span className={`badge ${d.campaign.status === "sent" ? "confirmed" : "pending"}`} style={{ marginTop: 4 }}>{d.campaign.status}</span>
        </div>

        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {/* ---- Analytics ---- */}
        <div className="stat-grid" style={{ marginTop: "16px" }}>
          <div className="stat-tile"><div className="stat-label">Sent</div><div className="stat-value">{s.attempted}</div>{s.bounced > 0 && <div className="text-muted" style={{ fontSize: "11.5px" }}>{s.bounced} bounced</div>}</div>
          <div className="stat-tile"><div className="stat-label">Opened</div><div className="stat-value">{s.openRate}%</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{s.opened} {s.opened === 1 ? "person" : "people"}{s.openedAutomaticOnly > 0 && ` · ${s.openedAutomaticOnly} more automatic only`}</div></div>
          <div className="stat-tile"><div className="stat-label">Clicked</div><div className="stat-value">{s.clickRate}%</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{s.clicked} {s.clicked === 1 ? "person" : "people"}{s.automaticOnly > 0 && ` · ${s.automaticOnly} more automatic only`}</div></div>
          <div className="stat-tile"><div className="stat-label">Unsubscribed</div><div className="stat-value">{s.unsubscribed}</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{s.unsubscribeRate}%</div></div>
          <div className="stat-tile"><div className="stat-label">Still to send</div><div className="stat-value">{s.queued}</div><div className="text-muted" style={{ fontSize: "11.5px" }}>of {s.total} recipients</div></div>
        </div>
        <p className="text-muted" style={{ fontSize: "11.5px", marginTop: "6px" }}>
          Likely automatic activity is left out: opens and clicks within {AUTO_SECONDS} seconds of sending, and {BURST_LINKS} or more
          different links clicked within {BURST_SECONDS} seconds. A real click counts as an open. This is judged on timing, so it
          can be wrong, and opens are the rougher figure: some mail apps load images later by themselves, and others block them. {s.failed + s.bounced + s.suppressed > 0 && `${s.failed} failed · ${s.bounced} bounced · ${s.suppressed} skipped (unsubscribed or bounced before).`}
        </p>

        {/* ---- Send ---- */}
        <div className="section-title">Send</div>
        <div className="card">
          <p style={{ fontSize: "13px", margin: "0 0 10px" }}>
            {d.sending.configured
              ? <>Each click sends up to 50 emails. <strong>{d.sending.remainingToday}</strong> more can go out in the next 24 hours.</>
              : <span className="text-error">{ERRORS.sending_not_configured}</span>}
          </p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              className="btn primary"
              disabled={busy || !canSend}
              onClick={() => {
                const n = Math.min(50, s.queued, d.sending.remainingToday);
                if (window.confirm(`Send this newsletter to the next ${n} recipient${n === 1 ? "" : "s"}? This can't be undone.`)) {
                  call("/send", { action: "send_batch" }, (b) => `Sent ${b.sent}.${b.skipped ? ` Skipped ${b.skipped} (unsubscribed or bounced).` : ""}`);
                }
              }}
            >
              {busy ? "Working…" : `Send next batch (${Math.min(50, s.queued, d.sending.remainingToday)})`}
            </button>
            {s.failed > 0 && (
              <button className="btn ghost" disabled={busy} onClick={() => call("/send", { action: "retry_failed" }, (b) => `${b.requeued} failed emails put back in the queue.`)}>
                Retry {s.failed} failed
              </button>
            )}
          </div>
          <div style={{ display: "flex", gap: "8px", marginTop: "14px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field" style={{ margin: 0, flex: "1 1 220px" }}>
              <label>Send a test copy to</label>
              <input type="email" value={testEmail} onChange={(e) => setTestEmail(e.target.value)} placeholder="you@example.com" />
            </div>
            <button className="btn ghost" disabled={busy || !testEmail || !d.sending.configured} onClick={() => call("/test", { email: testEmail }, () => `Test sent to ${testEmail}.`)}>
              Send test
            </button>
          </div>
        </div>

        {/* ---- Recipients ---- */}
        {d.campaign.status !== "sent" && (
          <>
            <div className="section-title">Add recipients</div>
            <div className="card">
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end", marginBottom: "14px" }}>
                <div className="field" style={{ margin: 0, flex: "1 1 200px" }}>
                  <label>CRM list</label>
                  <select value={crmListId} onChange={(e) => setCrmListId(e.target.value)}>
                    <option value="">{d.crmLists.length ? "Choose a saved list…" : "No saved lists yet (make one in Admin → CRM → Lists)"}</option>
                    {d.crmLists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                </div>
                <button
                  className="btn primary"
                  disabled={busy || !crmListId}
                  onClick={() => call("/recipients", { source: "crm", listId: crmListId }, (b) => `Found ${b.found} contacts, added ${b.added} (duplicates skipped${b.alreadySuppressed ? `, ${b.alreadySuppressed} already on the do-not-email list` : ""}${b.skippedCompanies ? `; ${b.skippedCompanies} companies left out as sole traders or "not a fit"` : ""}).`)}
                >
                  Add from CRM list
                </button>
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
                <div className="field" style={{ margin: 0, flex: "1 1 200px" }}>
                  <label>HubSpot list ID</label>
                  <input value={listId} onChange={(e) => setListId(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 17 (Covered: Venue newsletter)" />
                </div>
                <button className="btn primary" disabled={busy || !listId} onClick={() => call("/recipients", { source: "hubspot", listId }, (b) => `Found ${b.found} in HubSpot, added ${b.added} (duplicates skipped${b.alreadySuppressed ? `, ${b.alreadySuppressed} already unsubscribed` : ""}).`)}>
                  Import from HubSpot
                </button>
              </div>
              <p className="text-muted" style={{ fontSize: "11.5px", margin: "6px 0 14px" }}>
                The list ID is the number in the list&apos;s web address in HubSpot. Each contact&apos;s venue name and outreach first line come with them.
              </p>
              <div className="field" style={{ margin: 0 }}>
                <label>Or paste addresses (one per line: email, venue name, first line)</label>
                <textarea value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"info@venue.co.uk, The Example Arms"} style={{ minHeight: "80px" }} />
              </div>
              <button className="btn ghost" style={{ marginTop: "8px" }} disabled={busy || !paste.trim()} onClick={() => call("/recipients", { source: "paste", text: paste }, (b) => { setPaste(""); return `Added ${b.added}${b.invalid ? `, ${b.invalid} lines weren't valid emails` : ""}.`; })}>
                Add pasted list
              </button>
            </div>
          </>
        )}

        {/* ---- Links ---- */}
        <div className="section-title">Clicks by link</div>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: "12.5px", borderCollapse: "collapse" }}>
            <thead><tr style={{ textAlign: "left" }}><th style={{ padding: "10px 14px" }}>Link</th><th style={{ padding: "10px 8px" }}>People</th><th style={{ padding: "10px 8px" }}>Clicks</th><th style={{ padding: "10px 14px" }}>Automatic</th></tr></thead>
            <tbody>
              {d.links.map((l) => (
                <tr key={l.index} style={{ borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                  <td style={{ padding: "8px 14px", wordBreak: "break-all" }} title={l.url}>{linkLabel(l.url)}</td>
                  <td style={{ padding: "8px" }}>{l.uniqueClicks}</td>
                  <td style={{ padding: "8px" }}>{l.clicks}</td>
                  <td style={{ padding: "8px 14px" }} className="text-muted">{l.automaticClicks}</td>
                </tr>
              ))}
              {d.links.length === 0 && <tr><td colSpan={4} style={{ padding: "10px 14px" }} className="text-muted">No links in this email.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="section-title">Recipients ({d.recipients.length})</div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "8px" }}>
          {(["all", "opened", "clicked", "unsubscribed", "problems"] as const).map((f) => (
            <button key={f} className={`btn ${filter === f ? "primary" : "ghost"}`} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: "12.5px", borderCollapse: "collapse", minWidth: "560px" }}>
            <thead><tr style={{ textAlign: "left" }}>
              <th style={{ padding: "10px 14px" }}>Venue / email</th><th style={{ padding: "10px 8px" }}>Status</th>
              <th style={{ padding: "10px 8px" }}>Opened</th><th style={{ padding: "10px 14px" }}>Clicked</th>
            </tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                  <td style={{ padding: "8px 14px" }}>
                    <div style={{ fontWeight: 600 }}>{r.venueName ?? "—"}</div>
                    <div className="text-muted">{r.email}</div>
                  </td>
                  <td style={{ padding: "8px" }}>
                    <span className={`badge ${r.unsubscribedAt ? "pending" : RECIPIENT_BADGE[r.status] ?? "pending"}`} style={{ marginTop: 0 }}>{r.unsubscribedAt ? "unsubscribed" : r.status}</span>
                    {r.error && <div className="text-error" style={{ fontSize: "11px", marginTop: "4px" }}>{r.error}</div>}
                  </td>
                  <td style={{ padding: "8px" }}>{r.firstOpenedAt ? `${fmt(r.firstOpenedAt)}${r.openCount > 1 ? ` (×${r.openCount})` : ""}` : r.automaticOpenOnly ? <span className="text-muted">automatic only</span> : ""}</td>
                  <td style={{ padding: "8px 14px" }}>{r.firstClickedAt ? `${fmt(r.firstClickedAt)}${r.clickCount > 1 ? ` (×${r.clickCount})` : ""}` : r.automaticClicks > 0 ? <span className="text-muted">automatic only</span> : ""}</td>
                </tr>
              ))}
              {shown.length === 0 && <tr><td colSpan={4} style={{ padding: "10px 14px" }} className="text-muted">Nobody here yet.</td></tr>}
            </tbody>
          </table>
        </div>

        {/* ---- Preview ---- */}
        <div className="section-title">Preview</div>
        <button className="btn ghost" onClick={() => setShowPreview((v) => !v)}>{showPreview ? "Hide preview" : "Show preview"}</button>
        {showPreview && (
          <iframe
            title="Newsletter preview"
            sandbox=""
            srcDoc={d.preview}
            style={{ width: "100%", height: "900px", border: "1px solid rgba(31,38,35,0.12)", borderRadius: "10px", marginTop: "10px", background: "#fff" }}
          />
        )}

        {!d.campaign.firstSentAt && (
          <p style={{ marginTop: "28px" }}>
            <button className="dispute-link" onClick={remove}>Delete this draft</button>
          </p>
        )}
      </div>
    </div>
  );
}
