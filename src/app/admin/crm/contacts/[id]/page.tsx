"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TasksPanel } from "../../tasks-panel";
import { CrmNav, EmailStatusBadge, StageBadge, Timeline, WIDE, fmtDay, type TimelineItem } from "../../crm-ui";

interface Detail {
  contact: {
    id: string; email: string; firstName: string | null; lastName: string | null; phone: string | null; jobTitle: string | null;
    repliedAt: string | null; emailStatus: string; company: { id: string; name: string; stage: string; legalForm: string } | null;
  };
  timeline: TimelineItem[];
  enrollments: { id: string; status: string; stopReason: string | null; nextPosition: number; nextSendAt: string | null; sequence: { id: string; name: string }; totalSteps: number }[];
  sequences: { id: string; name: string; active: boolean }[];
}

export default function ContactPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [edit, setEdit] = useState({ firstName: "", lastName: "", jobTitle: "", phone: "" });
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [seqId, setSeqId] = useState("");

  async function enrol() {
    setBusy(true); setError(null); setNotice(null);
    const res = await fetch("/api/admin/marketing/sequences/" + seqId, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "enrol", contactIds: [params.id] }) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can enrol people." : b.error === "no_steps" ? "That sequence has no emails yet." : "Could not enrol them.");
    const why = Object.keys(b.skipped ?? {})[0];
    if (b.enrolled) { setNotice("Enrolled. Their first email goes out on the next run."); setSeqId(""); await load(); }
    else setError("Not enrolled: " + (why ?? "not eligible") + ".");
  }

  async function load() {
    const res = await fetch(`/api/admin/crm/contacts/${params.id}`);
    if (!res.ok) return setError(res.status === 404 ? "Contact not found." : "Could not load — are you logged in as an admin?");
    const b: Detail = await res.json();
    setD(b);
    setEdit({ firstName: b.contact.firstName ?? "", lastName: b.contact.lastName ?? "", jobTitle: b.contact.jobTitle ?? "", phone: b.contact.phone ?? "" });
    setDirty(false);
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [params.id]);

  async function send(method: "PATCH" | "POST", body: object, ok: string) {
    setBusy(true); setError(null); setNotice(null);
    const res = await fetch(`/api/admin/crm/contacts/${params.id}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can change contacts." : "Something went wrong.");
    setNotice(ok);
    await load();
  }

  async function del() {
    if (!d || !window.confirm(`Delete ${d.contact.email}? Their email history in newsletters stays, but the CRM record goes.`)) return;
    const res = await fetch(`/api/admin/crm/contacts/${params.id}`, { method: "DELETE" });
    if (!res.ok) return setError("Could not delete it.");
    router.push("/admin/crm/contacts");
  }

  if (!d) return <div className="page" style={WIDE}><CrmNav /><div className="content">{error ? <p className="mono text-error">{error}</p> : <p className="text-muted">Loading…</p>}</div></div>;
  const c = d.contact;
  const name = [c.firstName, c.lastName].filter(Boolean).join(" ");
  const field = (k: keyof typeof edit, label: string) => (
    <div className="field"><label>{label}</label><input value={edit[k]} onChange={(e) => { setEdit({ ...edit, [k]: e.target.value }); setDirty(true); }} /></div>
  );

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <p style={{ margin: "0 0 6px", fontSize: "12.5px" }}><Link href="/admin/crm/contacts">← All contacts</Link></p>
        <h1 style={{ fontSize: "24px", margin: 0 }}>{name || c.email}</h1>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px", alignItems: "center" }}>
          {name && <span className="text-muted" style={{ fontSize: "13px" }}>{c.email}</span>}
          <EmailStatusBadge status={c.emailStatus} />
          {c.emailStatus === "ok" && <span className="badge confirmed" style={{ marginTop: 0 }}>can email</span>}
          {c.repliedAt && <span className="badge pending" style={{ marginTop: 0 }}>replied {fmtDay(c.repliedAt)}</span>}
        </div>
        {c.company && (
          <p style={{ fontSize: "13px", margin: "10px 0 0" }}>
            <Link href={`/admin/crm/companies/${c.company.id}`} style={{ fontWeight: 600 }}>{c.company.name}</Link> <StageBadge stage={c.company.stage} />
          </p>
        )}
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}

        <div className="crm-grid">
          <div>
            <div className="section-title">Details</div>
            <div className="card">
              {field("firstName", "First name")}{field("lastName", "Last name")}{field("jobTitle", "Job title")}{field("phone", "Phone")}
              <button className="btn primary" disabled={busy || !dirty} onClick={() => send("PATCH", edit, "Saved.")}>{dirty ? "Save changes" : "Saved"}</button>
            </div>

            <div className="section-title">When they reply</div>
            <div className="card">
              <p className="text-muted" style={{ fontSize: "12.5px", margin: "0 0 10px" }}>
                Replies arrive in the info@ inbox, so record them here. Marking someone as asking us to stop adds them to the do-not-email list for good.
              </p>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <button className="btn ghost" disabled={busy} onClick={() => send("POST", { action: "replied" }, "Marked as replied.")}>Mark as replied</button>
                <button
                  className="btn ghost" disabled={busy || c.emailStatus !== "ok"}
                  onClick={() => { if (window.confirm(`Add ${c.email} to the do-not-email list? They won't get any newsletters or automated emails from Covered. This can't be undone here.`)) send("POST", { action: "do_not_email" }, "Added to the do-not-email list."); }}
                >
                  They asked us to stop
                </button>
              </div>
            </div>
            <div className="section-title">Sequences</div>
            <div className="card">
              {d.enrollments.length === 0 && <p className="text-muted" style={{ fontSize: "13px", margin: "0 0 10px" }}>Not in any sequence.</p>}
              {d.enrollments.map((e) => (
                <div key={e.id} style={{ padding: "6px 0", fontSize: "13px" }}>
                  <Link href={"/admin/marketing/sequences/" + e.sequence.id} style={{ fontWeight: 600 }}>{e.sequence.name}</Link>{" "}
                  <span className={"badge " + (e.status === "active" ? "pending" : e.status === "completed" || e.status === "replied" ? "confirmed" : "rejected")} style={{ marginTop: 0 }}>
                    {e.status === "active" ? "email " + (e.nextPosition + 1) + " of " + e.totalSteps + " due " + (e.nextSendAt ? new Date(e.nextSendAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "") : e.status === "ineligible" || e.status === "stopped_manual" ? "stopped" : e.status}
                  </span>
                  {e.stopReason && e.status !== "completed" && <div className="text-muted" style={{ fontSize: "11.5px" }}>{e.stopReason}</div>}
                </div>
              ))}
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "8px" }}>
                <select value={seqId} onChange={(e) => setSeqId(e.target.value)} style={{ flex: "1 1 180px" }}>
                  <option value="">Enrol in a sequence…</option>
                  {d.sequences.filter((s) => !d.enrollments.some((e) => e.sequence.id === s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (off)"}</option>)}
                </select>
                <button className="btn primary" disabled={busy || !seqId} onClick={enrol}>Enrol</button>
              </div>
            </div>
            <p style={{ marginTop: "18px" }}><button className="dispute-link" onClick={del}>Delete this contact</button></p>
          </div>

          <div>
            <div className="section-title">Follow-up tasks</div>
            <TasksPanel contactId={params.id} />
            <div className="section-title">Notes and activity</div>
            <div className="card">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note…" style={{ minHeight: "70px" }} />
              <button className="btn primary" style={{ marginTop: "8px" }} disabled={busy || !note.trim()} onClick={async () => { await send("POST", { action: "note", note }, "Note added."); setNote(""); }}>Add note</button>
            </div>
            <div className="card"><Timeline items={d.timeline} /></div>
          </div>
        </div>
      </div>
      <style>{`
        .crm-grid { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: 18px; align-items: start; }
        @media (max-width: 860px) { .crm-grid { grid-template-columns: minmax(0, 1fr); } }
      `}</style>
    </div>
  );
}
