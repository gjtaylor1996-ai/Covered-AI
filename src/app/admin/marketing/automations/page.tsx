"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "../marketing-nav";

interface TriggerInfo { label: string; audience: "venue" | "worker"; description: string; delayHelp: string; defaultDelayDays: number }
interface Row {
  id: string; name: string; trigger: string; delayDays: number; enabled: boolean; lastRunAt: string | null;
  template: { id: string; name: string };
  stats: { sent: number; openRate: number; clickRate: number; unsubscribed: number };
}

export default function AutomationsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [triggers, setTriggers] = useState<Record<string, TriggerInfo>>({});
  const [templates, setTemplates] = useState<{ id: string; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", trigger: "", delayDays: "3", templateId: "" });

  async function load() {
    const res = await fetch("/api/admin/marketing/automations");
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    const b = await res.json();
    setRows(b.automations);
    setTriggers(b.triggers);
    setTemplates(b.templates);
  }
  useEffect(() => {
    load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/marketing/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, delayDays: Number.parseInt(form.delayDays, 10) || 0 }),
    });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(b.error === "needs_ops_manager" ? "Only an ops manager or super admin can create automations." : "Could not create it. Check every field is filled in.");
    router.push(`/admin/marketing/automations/${b.automation.id}`);
  }

  async function toggle(r: Row) {
    if (!r.enabled && !window.confirm(`Switch on "${r.name}"? From now on it will email people automatically, once each, when they qualify.`)) return;
    const res = await fetch(`/api/admin/marketing/automations/${r.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled: !r.enabled }),
    });
    if (!res.ok) setError("Could not change it.");
    await load();
  }

  const chosen = triggers[form.trigger];

  return (
    <div className="page">
      <MarketingNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>Automations</h1>
          {!open && <button className="btn primary" onClick={() => setOpen(true)}>+ New automation</button>}
        </div>
        <p className="text-muted why-box">
          Each automation emails a person once, when they qualify, checked every morning (you can also run one straight away).
          Switching one on covers people who reach the wait time from then on, plus anyone who reached it in the week before;
          nobody older is emailed. Unsubscribed and bounced addresses are always skipped.
        </p>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {open && (
          <form className="card" onSubmit={create}>
            <div className="field">
              <label>When should it send?</label>
              <select required value={form.trigger} onChange={(e) => {
                const t = triggers[e.target.value];
                setForm({ ...form, trigger: e.target.value, delayDays: String(t?.defaultDelayDays ?? 3), name: form.name || t?.label || "" });
              }}>
                <option value="">Choose…</option>
                {Object.entries(triggers).map(([k, t]) => <option key={k} value={k}>{t.audience === "venue" ? "Venue" : "Worker"}: {t.label}</option>)}
              </select>
              {chosen && <p className="text-muted" style={{ fontSize: "12px", margin: "6px 0 0" }}>{chosen.description}</p>}
            </div>
            <div className="field" style={{ maxWidth: "260px" }}>
              <label>Wait (days)</label>
              <input type="number" min={0} max={365} required value={form.delayDays} onChange={(e) => setForm({ ...form, delayDays: e.target.value })} />
              {chosen && <p className="text-muted" style={{ fontSize: "12px", margin: "6px 0 0" }}>{chosen.delayHelp}</p>}
            </div>
            <div className="field">
              <label>Email to send</label>
              <select required value={form.templateId} onChange={(e) => setForm({ ...form, templateId: e.target.value })}>
                <option value="">Choose…</option>
                {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              {templates.length === 0 && <p className="text-muted" style={{ fontSize: "12px", margin: "6px 0 0" }}>Create an email in the Emails tab first.</p>}
            </div>
            <div className="field">
              <label>Name</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? "Creating…" : "Create (switched off)"}</button>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        )}

        {rows === null ? (
          <p className="text-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-muted">No automations yet. Add the starter set from the Overview tab, or create one.</p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start" }}>
                <Link href={`/admin/marketing/automations/${r.id}`} style={{ textDecoration: "none", color: "inherit", minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14.5px" }}>{r.name}</div>
                  <div className="text-muted" style={{ fontSize: "12px" }}>
                    {triggers[r.trigger]?.label} · after {r.delayDays} day{r.delayDays === 1 ? "" : "s"} · sends &quot;{r.template.name}&quot;
                  </div>
                </Link>
                <button className={`btn ${r.enabled ? "primary" : "ghost"}`} style={{ flexShrink: 0 }} onClick={() => toggle(r)}>
                  {r.enabled ? "On" : "Off"}
                </button>
              </div>
              <div className="text-muted" style={{ fontSize: "12.5px", marginTop: "8px" }}>
                {r.stats.sent} sent · {r.stats.openRate}% opened · {r.stats.clickRate}% clicked · {r.stats.unsubscribed} unsubscribed
                {r.lastRunAt ? ` · last checked ${new Date(r.lastRunAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
