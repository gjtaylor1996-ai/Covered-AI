"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "../../marketing-nav";

interface Detail {
  automation: {
    id: string; name: string; trigger: string; delayDays: number; enabled: boolean; enabledAt: string | null; lastRunAt: string | null;
    template: { id: string; name: string; subject: string };
  };
  trigger: { label: string; audience: string; description: string; delayHelp: string };
  stats: { sent: number; failed: number; suppressed: number; opened: number; openedAutomaticOnly: number; clicked: number; automaticOnly: number; unsubscribed: number; openRate: number; clickRate: number };
  upcoming: { count: number; sample: string[] };
  sends: { id: string; email: string; status: string; error: string | null; sentAt: string | null; firstOpenedAt: string | null; automaticOpenOnly: boolean; firstClickedAt: string | null; clickCount: number; automaticClicks: number; unsubscribedAt: string | null }[];
  templates: { id: string; name: string }[];
  sending: { configured: boolean; remainingToday: number };
}

const fmt = (d: string | null) => (d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
const BADGE: Record<string, string> = { sent: "confirmed", failed: "rejected", suppressed: "rejected" };

export default function AutomationPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState({ name: "", delayDays: "0", templateId: "" });

  async function load() {
    const res = await fetch(`/api/admin/marketing/automations/${params.id}`);
    if (!res.ok) return setError(res.status === 404 ? "Automation not found." : "Could not load — are you logged in as an admin?");
    const b: Detail = await res.json();
    setD(b);
    setEdit({ name: b.automation.name, delayDays: String(b.automation.delayDays), templateId: b.automation.template.id });
  }
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.id]);

  async function patch(body: object, ok: string) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/marketing/automations/${params.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can change automations." : "Could not save.");
    setNotice(ok);
    await load();
  }

  async function action(a: "run" | "retry_failed") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/marketing/automations/${params.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: a }) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      const msg: Record<string, string> = {
        not_enabled: "Switch it on first.",
        sending_not_configured: "Sending isn't set up yet: add RESEND_API_KEY and NEWSLETTER_FROM in Vercel.",
        needs_ops_manager: "Only an ops manager or super admin can do that.",
      };
      return setError(msg[b.error] ?? "Something went wrong.");
    }
    setNotice(a === "run"
      ? `Sent ${b.sent}${b.skipped ? `, skipped ${b.skipped} (unsubscribed or bounced)` : ""}${b.waiting ? `, ${b.waiting} waiting for tomorrow's allowance` : ""}${b.error ? `. Error: ${b.error}` : ""}.`
      : `${b.cleared} failed sends cleared; they'll be tried again on the next run.`);
    await load();
  }

  async function del() {
    if (!d || !window.confirm(`Delete "${d.automation.name}"? Its send history goes too. This can't be undone.`)) return;
    const res = await fetch(`/api/admin/marketing/automations/${params.id}`, { method: "DELETE" });
    if (!res.ok) return setError("Could not delete it.");
    router.push("/admin/marketing/automations");
  }

  if (!d) return <div className="page"><MarketingNav /><div className="content">{error ? <p className="mono text-error">{error}</p> : <p className="text-muted">Loading…</p>}</div></div>;
  const a = d.automation;
  const s = d.stats;
  const changed = edit.name !== a.name || Number.parseInt(edit.delayDays, 10) !== a.delayDays || edit.templateId !== a.template.id;

  return (
    <div className="page">
      <MarketingNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start" }}>
          <div style={{ minWidth: 0 }}>
            <h1 style={{ fontSize: "22px", margin: 0 }}>{a.name}</h1>
            <p className="text-muted" style={{ fontSize: "13px", margin: "4px 0 0" }}>{d.trigger.description}</p>
          </div>
          <button
            className={`btn ${a.enabled ? "primary" : "ghost"}`}
            disabled={busy}
            onClick={() => {
              if (!a.enabled && !window.confirm("Switch this on? From now on it will email people automatically, once each, when they qualify.")) return;
              patch({ enabled: !a.enabled }, a.enabled ? "Switched off." : "Switched on. It runs every morning; use Run now to send straight away.");
            }}
          >
            {a.enabled ? "On · switch off" : "Off · switch on"}
          </button>
        </div>
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        <div className="stat-grid" style={{ marginTop: "14px" }}>
          <div className="stat-tile"><div className="stat-label">Sent</div><div className="stat-value">{s.sent}</div></div>
          <div className="stat-tile"><div className="stat-label">Opened</div><div className="stat-value">{s.openRate}%</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{s.opened} {s.opened === 1 ? "person" : "people"}{s.openedAutomaticOnly > 0 && ` · ${s.openedAutomaticOnly} more automatic only`}</div></div>
          <div className="stat-tile"><div className="stat-label">Clicked</div><div className="stat-value">{s.clickRate}%</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{s.clicked} {s.clicked === 1 ? "person" : "people"}{s.automaticOnly > 0 && ` · ${s.automaticOnly} more automatic only`}</div></div>
          <div className="stat-tile"><div className="stat-label">Unsubscribed</div><div className="stat-value">{s.unsubscribed}</div></div>
          <div className="stat-tile"><div className="stat-label">{a.enabled ? "Due to send" : "Would qualify now"}</div><div className="stat-value">{d.upcoming.count}</div></div>
        </div>
        {d.upcoming.count > 0 && (
          <p className="text-muted" style={{ fontSize: "12px", marginTop: "6px" }}>
            {a.enabled ? "Next to receive it: " : "If switched on now, these would get it on the first run (they reached the wait time in the last week): "}
            {d.upcoming.sample.join(", ")}{d.upcoming.count > d.upcoming.sample.length ? ` and ${d.upcoming.count - d.upcoming.sample.length} more` : ""}
          </p>
        )}

        <div className="section-title">Send</div>
        <div className="card">
          <p style={{ fontSize: "13px", margin: "0 0 10px" }}>
            {a.enabled ? "Checked every morning." : "Switched off: nothing sends."}
            {a.lastRunAt && ` Last checked ${fmt(a.lastRunAt)}.`}
            {d.sending.configured ? ` ${d.sending.remainingToday} emails left in today's allowance.` : " Sending isn't set up yet."}
          </p>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button
              className="btn primary"
              disabled={busy || !a.enabled || !d.sending.configured || d.upcoming.count === 0}
              onClick={() => { if (window.confirm(`Send now to the ${d.upcoming.count} people due?`)) action("run"); }}
            >
              Run now ({d.upcoming.count})
            </button>
            {s.failed > 0 && <button className="btn ghost" disabled={busy} onClick={() => action("retry_failed")}>Retry {s.failed} failed</button>}
          </div>
        </div>

        <div className="section-title">Settings</div>
        <div className="card">
          <div className="field"><label>Name</label><input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></div>
          <div className="field" style={{ maxWidth: "260px" }}>
            <label>Wait (days)</label>
            <input type="number" min={0} max={365} value={edit.delayDays} onChange={(e) => setEdit({ ...edit, delayDays: e.target.value })} />
            <p className="text-muted" style={{ fontSize: "12px", margin: "6px 0 0" }}>{d.trigger.delayHelp}</p>
          </div>
          <div className="field">
            <label>Email to send</label>
            <select value={edit.templateId} onChange={(e) => setEdit({ ...edit, templateId: e.target.value })}>
              {d.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <p style={{ fontSize: "12px", margin: "6px 0 0" }}>
              <Link href={`/admin/marketing/templates/${a.template.id}`}>Edit &quot;{a.template.name}&quot; →</Link>
            </p>
          </div>
          <button className="btn primary" disabled={busy || !changed} onClick={() => patch({ name: edit.name, delayDays: Number.parseInt(edit.delayDays, 10) || 0, templateId: edit.templateId }, "Saved.")}>
            Save settings
          </button>
        </div>

        <div className="section-title">History ({d.sends.length})</div>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: "12.5px", borderCollapse: "collapse", minWidth: "520px" }}>
            <thead><tr style={{ textAlign: "left" }}><th style={{ padding: "10px 14px" }}>Email</th><th style={{ padding: "10px 8px" }}>Status</th><th style={{ padding: "10px 8px" }}>Sent</th><th style={{ padding: "10px 8px" }}>Opened</th><th style={{ padding: "10px 14px" }}>Clicked</th></tr></thead>
            <tbody>
              {d.sends.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                  <td style={{ padding: "8px 14px" }}>{r.email}</td>
                  <td style={{ padding: "8px" }}>
                    <span className={`badge ${r.unsubscribedAt ? "pending" : BADGE[r.status] ?? "pending"}`} style={{ marginTop: 0 }}>{r.unsubscribedAt ? "unsubscribed" : r.status}</span>
                    {r.error && <div className="text-error" style={{ fontSize: "11px", marginTop: "4px" }}>{r.error}</div>}
                  </td>
                  <td style={{ padding: "8px" }}>{fmt(r.sentAt)}</td>
                  <td style={{ padding: "8px" }}>{fmt(r.firstOpenedAt)}{r.automaticOpenOnly && <span className="text-muted">automatic only</span>}</td>
                  <td style={{ padding: "8px 14px" }}>{fmt(r.firstClickedAt)}{r.clickCount > 1 ? ` (×${r.clickCount})` : ""}{!r.firstClickedAt && r.automaticClicks > 0 && <span className="text-muted">automatic only</span>}</td>
                </tr>
              ))}
              {d.sends.length === 0 && <tr><td colSpan={5} style={{ padding: "10px 14px" }} className="text-muted">Nothing sent yet.</td></tr>}
            </tbody>
          </table>
        </div>

        <p style={{ marginTop: "24px" }}><button className="dispute-link" onClick={del}>Delete this automation</button></p>
      </div>
    </div>
  );
}
