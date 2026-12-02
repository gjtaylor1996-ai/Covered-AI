"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "../marketing-nav";

interface Row {
  id: string; name: string; active: boolean; allowUnchecked: boolean; steps: number;
  stats: { total: number; active: number; completed: number; replied: number; unsubscribed: number; stopped: number; dueNow: number; perStep: { sent: number; opened: number }[] };
}
interface Template { id: string; name: string; subject: string }
interface Step { templateId: string; delayDays: string }

export default function SequencesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [steps, setSteps] = useState<Step[]>([{ templateId: "", delayDays: "0" }, { templateId: "", delayDays: "4" }]);

  async function load() {
    const res = await fetch("/api/admin/marketing/sequences");
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    const b = await res.json();
    setRows(b.sequences); setTemplates(b.templates);
  }
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await fetch("/api/admin/marketing/sequences", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, steps: steps.map((s) => ({ templateId: s.templateId, delayDays: Number.parseInt(s.delayDays, 10) || 0 })) }),
    });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can create sequences." : "Could not create it. Check every step has an email chosen.");
    router.push(`/admin/marketing/sequences/${b.sequence.id}`);
  }

  async function starter() {
    setBusy(true); setError(null);
    const res = await fetch("/api/admin/marketing/sequences/starter", { method: "POST" });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can do that." : "Could not add the starter sequence.");
    if (b.created) router.push(`/admin/marketing/sequences/${b.sequence.id}`);
    else setNotice("The starter sequence is already there.");
  }

  const setStep = (i: number, patch: Partial<Step>) => setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="page">
      <MarketingNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>Sequences</h1>
          {!open && <button className="btn primary" onClick={() => setOpen(true)}>+ New sequence</button>}
        </div>
        <p className="text-muted why-box">
          A sequence is an intro email followed by follow-ups a set number of days apart, sent to contacts from the CRM. Each person leaves the
          moment they reply (you record that on their contact page), unsubscribe or bounce, or when their company signs up, is marked
          &quot;not a fit&quot;, or turns out to be a sole trader. It checks every weekday morning, and you can also run it straight away.
        </p>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}

        {open && (
          <form className="card" onSubmit={create}>
            <div className="field"><label>Name</label><input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. London venue outreach" /></div>
            {steps.map((s, i) => (
              <div key={i} style={{ display: "grid", gap: "8px", gridTemplateColumns: "auto 1fr 130px auto", alignItems: "end", marginBottom: "8px" }}>
                <div className="mono" style={{ fontSize: "12px", paddingBottom: "10px" }}>Email {i + 1}</div>
                <div className="field" style={{ margin: 0 }}>
                  {i === 0 && <label>Email to send</label>}
                  <select required value={s.templateId} onChange={(e) => setStep(i, { templateId: e.target.value })}>
                    <option value="">Choose…</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                </div>
                <div className="field" style={{ margin: 0 }}>
                  {i === 0 && <label>{i === 0 ? "Days after enrolling" : ""}</label>}
                  {i > 0 && <label style={{ visibility: "hidden" }}>x</label>}
                  <input type="number" min={0} max={120} value={s.delayDays} onChange={(e) => setStep(i, { delayDays: e.target.value })} title={i === 0 ? "Days after enrolling" : "Days after the previous email"} />
                </div>
                <button type="button" className="btn ghost" disabled={steps.length <= 1} onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <p className="text-muted" style={{ fontSize: "11.5px", margin: "0 0 10px" }}>The wait on each follow-up counts from the previous email. 0 on the first email sends it on the next run.</p>
            {steps.length < 8 && <button type="button" className="btn ghost" onClick={() => setSteps((x) => [...x, { templateId: "", delayDays: "5" }])}>+ Add a follow-up</button>}
            <div style={{ display: "flex", gap: "8px", marginTop: "14px" }}>
              <button className="btn primary" disabled={busy}>{busy ? "Creating…" : "Create (switched off)"}</button>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        )}

        {rows === null ? <p className="text-muted">Loading…</p> : rows.length === 0 ? (
          <div className="card" style={{ marginTop: "12px" }}>
            <div style={{ fontWeight: 600, fontSize: "14px" }}>Start with your outreach emails</div>
            <p className="text-muted" style={{ fontSize: "13px", margin: "6px 0 12px" }}>
              Adds a ready-made sequence using your approved wording: the intro, a follow-up after 4 days, and a final note 9 days later. It starts switched off.
            </p>
            <button className="btn primary" disabled={busy} onClick={starter}>{busy ? "Adding…" : "Add the outreach sequence"}</button>
          </div>
        ) : rows.map((r) => (
          <Link key={r.id} href={`/admin/marketing/sequences/${r.id}`} className="card" style={{ display: "block", textDecoration: "none", color: "inherit" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: "14.5px" }}>{r.name}</div>
                <div className="text-muted" style={{ fontSize: "12px" }}>{r.steps} email{r.steps === 1 ? "" : "s"}{r.allowUnchecked ? " · includes companies not yet checked" : " · limited companies only"}</div>
              </div>
              <span className={`badge ${r.active ? "confirmed" : "pending"}`} style={{ marginTop: 0, flexShrink: 0 }}>{r.active ? "on" : "off"}</span>
            </div>
            <div className="text-muted" style={{ fontSize: "12.5px", marginTop: "8px" }}>
              {r.stats.total} enrolled · {r.stats.active} in progress · {r.stats.replied} replied · {r.stats.completed} finished · {r.stats.unsubscribed} unsubscribed
              {r.stats.dueNow ? ` · ${r.stats.dueNow} due now` : ""}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
