"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "../../marketing-nav";

interface StepStats { sent: number; opened: number; clicked: number; openRate: number; clickRate: number }
interface Detail {
  sequence: { id: string; name: string; active: boolean; allowUnchecked: boolean };
  steps: { position: number; delayDays: number; template: { id: string; name: string; subject: string }; stats: StepStats | null }[];
  stats: { total: number; active: number; completed: number; replied: number; unsubscribed: number; stopped: number; dueNow: number };
  enrollments: {
    id: string; status: string; stopReason: string | null; nextPosition: number; nextSendAt: string | null; enrolledAt: string;
    contact: { id: string; email: string; firstName: string | null; lastName: string | null; company: { id: string; name: string } | null };
    sends: { position: number; sentAt: string | null; firstOpenedAt: string | null; firstClickedAt: string | null }[];
  }[];
  templates: { id: string; name: string }[];
  lists: { id: string; name: string }[];
  sending: { configured: boolean; remainingToday: number };
}

const STATUS_LABEL: Record<string, string> = { active: "in progress", completed: "finished", replied: "replied", unsubscribed: "unsubscribed", ineligible: "stopped", stopped_manual: "stopped by hand" };
const STATUS_TONE: Record<string, string> = { active: "pending", completed: "confirmed", replied: "confirmed", unsubscribed: "rejected", ineligible: "rejected", stopped_manual: "rejected" };
const fmt = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "");

export default function SequencePage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editSteps, setEditSteps] = useState<{ templateId: string; delayDays: string }[] | null>(null);
  const [name, setName] = useState("");
  const [listId, setListId] = useState("");
  const [filter, setFilter] = useState("all");

  async function load() {
    const res = await fetch(`/api/admin/marketing/sequences/${params.id}`);
    if (!res.ok) return setError(res.status === 404 ? "Sequence not found." : "Could not load — are you logged in as an admin?");
    const b: Detail = await res.json();
    setD(b); setName(b.sequence.name);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [params.id]);

  async function call(method: "PATCH" | "POST" | "DELETE", body: object | undefined, ok: (b: Record<string, unknown>) => string) {
    setBusy(true); setError(null); setNotice(null);
    const res = await fetch(`/api/admin/marketing/sequences/${params.id}`, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      const msg: Record<string, string> = {
        needs_ops_manager: "Only an ops manager or super admin can do that.",
        not_active: "Switch the sequence on first.",
        sending_not_configured: "Sending isn't set up yet: add RESEND_API_KEY and NEWSLETTER_FROM in Vercel.",
        cannot_remove_steps: "People are already in this sequence, so emails can be changed or added but not removed.",
        no_steps: "Add at least one email first.",
        nobody_to_enrol: "That list has no contacts with an email.",
      };
      setError(msg[b.error as string] ?? "Something went wrong.");
      return null;
    }
    setNotice(ok(b));
    await load();
    return b;
  }

  async function enrol() {
    const b = await call("POST", { action: "enrol", listId }, (r) => {
      const skipped = Object.entries((r.skipped ?? {}) as Record<string, number>);
      return `Enrolled ${r.enrolled}.${skipped.length ? ` Skipped: ${skipped.map(([k, v]) => `${v} (${k.toLowerCase()})`).join("; ")}.` : ""}`;
    });
    if (b) setListId("");
  }

  if (!d) return <div className="page"><MarketingNav /><div className="content">{error ? <p className="mono text-error">{error}</p> : <p className="text-muted">Loading…</p>}</div></div>;
  const s = d.stats;
  const seq = d.sequence;
  const shown = d.enrollments.filter((e) => filter === "all" || (filter === "active" ? e.status === "active" : filter === "stopped" ? ["ineligible", "stopped_manual", "unsubscribed"].includes(e.status) : e.status === filter));

  return (
    <div className="page" style={{ maxWidth: "980px" }}>
      <MarketingNav />
      <div className="content">
        <p style={{ margin: "0 0 6px", fontSize: "12.5px" }}><Link href="/admin/marketing/sequences">← All sequences</Link></p>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start", flexWrap: "wrap" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>{seq.name}</h1>
          <button
            className={`btn ${seq.active ? "primary" : "ghost"}`} disabled={busy}
            onClick={() => {
              if (!seq.active && !window.confirm("Switch this sequence on? From the next run it will email everyone enrolled whose first email is due.")) return;
              call("PATCH", { active: !seq.active }, () => (seq.active ? "Switched off. Nothing will send." : "Switched on. It runs every weekday morning; use Run now to send straight away."));
            }}
          >
            {seq.active ? "On · switch off" : "Off · switch on"}
          </button>
        </div>
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        <div className="stat-grid" style={{ marginTop: "14px" }}>
          <div className="stat-tile"><div className="stat-label">Enrolled</div><div className="stat-value">{s.total}</div></div>
          <div className="stat-tile"><div className="stat-label">In progress</div><div className="stat-value">{s.active}</div></div>
          <div className="stat-tile"><div className="stat-label">Replied</div><div className="stat-value">{s.replied}</div></div>
          <div className="stat-tile"><div className="stat-label">Finished</div><div className="stat-value">{s.completed}</div></div>
          <div className="stat-tile"><div className="stat-label">Unsubscribed</div><div className="stat-value">{s.unsubscribed}</div></div>
          <div className="stat-tile"><div className="stat-label">Due now</div><div className="stat-value">{s.dueNow}</div></div>
        </div>

        <div className="section-title">Send</div>
        <div className="card">
          <p style={{ fontSize: "13px", margin: "0 0 10px" }}>
            {seq.active ? "Checked every weekday morning." : "Switched off: nothing sends."}{" "}
            {d.sending.configured ? `${d.sending.remainingToday} emails left in today's allowance.` : "Sending isn't set up yet."}
          </p>
          <button
            className="btn primary" disabled={busy || !seq.active || !d.sending.configured || s.dueNow === 0}
            onClick={() => { if (window.confirm(`Send now to the ${s.dueNow} people due? Make sure you've recorded any replies first: anyone marked as replied is skipped.`)) call("POST", { action: "run" }, (r) => `Sent ${r.sent}${r.stopped ? `; stopped ${r.stopped} who are no longer eligible` : ""}${r.failed ? `; ${r.failed} rejected` : ""}${r.waiting ? `; ${r.waiting} waiting for tomorrow's allowance` : ""}.`); }}
          >
            Run now ({s.dueNow})
          </button>
          <p className="text-muted" style={{ fontSize: "11.5px", margin: "8px 0 0" }}>
            Replies reach your info@ inbox, so before each follow-up goes out, open the contact in the CRM and press &quot;Mark as replied&quot; for anyone who has answered. They&apos;re skipped automatically.
          </p>
        </div>

        <div className="section-title">Emails in this sequence</div>
        <div className="card">
          {editSteps === null ? (
            <>
              {d.steps.map((st) => (
                <div key={st.position} style={{ padding: "10px 0", borderTop: st.position ? "1px solid rgba(31,38,35,0.08)" : undefined }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", flexWrap: "wrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: "14px" }}>Email {st.position + 1}: <Link href={`/admin/marketing/templates/${st.template.id}`}>{st.template.name}</Link></div>
                      <div className="text-muted" style={{ fontSize: "12px" }}>
                        Subject: {st.template.subject} · {st.position === 0 ? (st.delayDays === 0 ? "sent as soon as someone is enrolled" : `${st.delayDays} days after enrolling`) : `${st.delayDays} days after email ${st.position}`}
                      </div>
                    </div>
                    {st.stats && <div className="text-muted" style={{ fontSize: "12.5px", textAlign: "right" }}>{st.stats.sent} sent · {st.stats.openRate}% opened · {st.stats.clickRate}% clicked</div>}
                  </div>
                </div>
              ))}
              <button className="btn ghost" style={{ marginTop: "8px" }} onClick={() => setEditSteps(d.steps.map((x) => ({ templateId: x.template.id, delayDays: String(x.delayDays) })))}>Edit emails and timing</button>
            </>
          ) : (
            <>
              {editSteps.map((x, i) => (
                <div key={i} style={{ display: "grid", gap: "8px", gridTemplateColumns: "auto 1fr 110px auto", alignItems: "center", marginBottom: "8px" }}>
                  <span className="mono" style={{ fontSize: "12px" }}>Email {i + 1}</span>
                  <select value={x.templateId} onChange={(e) => setEditSteps(editSteps.map((y, j) => (j === i ? { ...y, templateId: e.target.value } : y)))}>
                    {d.templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  <input type="number" min={0} max={120} value={x.delayDays} onChange={(e) => setEditSteps(editSteps.map((y, j) => (j === i ? { ...y, delayDays: e.target.value } : y)))} title="Days after the previous email" />
                  <button className="btn ghost" disabled={editSteps.length <= d.steps.length && s.total > 0} title="Emails can't be removed once people are enrolled" onClick={() => setEditSteps(editSteps.filter((_, j) => j !== i))}>✕</button>
                </div>
              ))}
              {editSteps.length < 8 && <button className="btn ghost" onClick={() => setEditSteps([...editSteps, { templateId: d.templates[0]?.id ?? "", delayDays: "5" }])}>+ Add a follow-up</button>}
              <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
                <button className="btn primary" disabled={busy} onClick={async () => { const r = await call("PATCH", { steps: editSteps.map((x) => ({ templateId: x.templateId, delayDays: Number.parseInt(x.delayDays, 10) || 0 })) }, () => "Saved. People already waiting use the new wording and timing from their next email."); if (r) setEditSteps(null); }}>Save</button>
                <button className="btn ghost" onClick={() => setEditSteps(null)}>Cancel</button>
              </div>
            </>
          )}
        </div>

        <div className="section-title">Enrol people</div>
        <div className="card">
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
            <div className="field" style={{ margin: 0, flex: "1 1 220px" }}>
              <label>CRM list</label>
              <select value={listId} onChange={(e) => setListId(e.target.value)}>
                <option value="">{d.lists.length ? "Choose a saved list…" : "No saved lists yet"}</option>
                {d.lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <button className="btn primary" disabled={busy || !listId} onClick={enrol}>Enrol everyone on the list</button>
          </div>
          <p className="text-muted" style={{ fontSize: "11.5px", margin: "8px 0 0" }}>
            Anyone not allowed is skipped and counted: sole traders, companies not marked as limited{seq.allowUnchecked ? " (not enforced here: this sequence also allows companies not yet checked)" : ""}, anyone who has replied or unsubscribed, and companies already signed up or marked not a fit.
            You can also enrol one contact or one company from its page in the CRM.
          </p>
          <label style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12.5px", marginTop: "12px", textTransform: "none", letterSpacing: "normal", fontFamily: "'IBM Plex Sans', sans-serif", color: "var(--ink)" }}>
            <input type="checkbox" style={{ width: "auto" }} checked={seq.allowUnchecked} disabled={busy}
              onChange={(e) => { if (e.target.checked && !window.confirm("Also allow companies you haven't checked? UK rules only allow cold marketing email to limited companies, so only tick this if you've checked them another way.")) return; call("PATCH", { allowUnchecked: e.target.checked }, () => "Saved."); }} />
            Also allow companies not yet checked as limited companies (sole traders are never allowed)
          </label>
        </div>

        <div className="section-title">People ({d.enrollments.length})</div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "8px" }}>
          {["all", "active", "replied", "completed", "stopped"].map((f) => <button key={f} className={`btn ${filter === f ? "primary" : "ghost"}`} onClick={() => setFilter(f)}>{f === "active" ? "in progress" : f === "completed" ? "finished" : f}</button>)}
        </div>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: "12.5px", borderCollapse: "collapse", minWidth: "620px" }}>
            <thead><tr style={{ textAlign: "left" }}><th style={{ padding: "10px 14px" }}>Contact</th><th style={{ padding: "10px 8px" }}>Status</th><th style={{ padding: "10px 8px" }}>Progress</th><th style={{ padding: "10px 8px" }}>Last email</th><th style={{ padding: "10px 14px" }} /></tr></thead>
            <tbody>
              {shown.map((e) => {
                const last = e.sends[0];
                return (
                  <tr key={e.id} style={{ borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                    <td style={{ padding: "8px 14px" }}>
                      <Link href={`/admin/crm/contacts/${e.contact.id}`} style={{ fontWeight: 600 }}>{[e.contact.firstName, e.contact.lastName].filter(Boolean).join(" ") || e.contact.email}</Link>
                      <div className="text-muted">{e.contact.company ? <Link href={`/admin/crm/companies/${e.contact.company.id}`}>{e.contact.company.name}</Link> : e.contact.email}</div>
                    </td>
                    <td style={{ padding: "8px" }}>
                      <span className={`badge ${STATUS_TONE[e.status]}`} style={{ marginTop: 0 }}>{STATUS_LABEL[e.status]}</span>
                      {e.stopReason && e.status !== "completed" && <div className="text-muted" style={{ fontSize: "11px", marginTop: "3px" }}>{e.stopReason}</div>}
                    </td>
                    <td style={{ padding: "8px" }}>
                      {e.status === "active" ? `Email ${e.nextPosition + 1} of ${d.steps.length} ${e.nextSendAt ? `due ${fmt(e.nextSendAt)}` : ""}` : last ? `${last.position + 1} of ${d.steps.length} sent` : "none sent"}
                    </td>
                    <td style={{ padding: "8px" }}>{last ? `${fmt(last.sentAt)}${last.firstClickedAt ? " · clicked" : last.firstOpenedAt ? " · opened" : ""}` : ""}</td>
                    <td style={{ padding: "8px 14px", textAlign: "right" }}>
                      {e.status === "active" && <button className="btn ghost" disabled={busy} onClick={() => call("POST", { action: "stop", enrollmentId: e.id }, () => "Stopped.")}>Stop</button>}
                    </td>
                  </tr>
                );
              })}
              {shown.length === 0 && <tr><td colSpan={5} style={{ padding: "12px 14px" }} className="text-muted">Nobody here yet.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="section-title">Name</div>
        <div className="card" style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <input value={name} onChange={(e) => setName(e.target.value)} style={{ flex: "1 1 240px" }} />
          <button className="btn ghost" disabled={busy || name === seq.name || !name.trim()} onClick={() => call("PATCH", { name }, () => "Saved.")}>Rename</button>
        </div>
        <p style={{ marginTop: "24px" }}>
          <button className="dispute-link" onClick={async () => { if (!window.confirm(`Delete "${seq.name}" and everyone's progress in it? This can't be undone.`)) return; const r = await call("DELETE", undefined, () => ""); if (r) router.push("/admin/marketing/sequences"); }}>Delete this sequence</button>
        </p>
      </div>
    </div>
  );
}
