"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TasksPanel } from "../../tasks-panel";
import { CrmNav, EmailStatusBadge, StageBadge, Timeline, WIDE, fmtDay, type TimelineItem } from "../../crm-ui";
import { KIND_LABELS, LEGAL_FORM_LABELS, OUTREACH_STAGES, STAGE_LABELS, type CrmStageKey, type LegalFormKey } from "@/lib/crm-constants";

interface Company {
  id: string; name: string; kind: "venue" | "education"; stage: CrmStageKey; legalForm: LegalFormKey;
  domain: string | null; city: string | null; area: string | null; venueType: string | null; venueCategory: string | null; cuisine: string | null;
  firstLine: string | null; fitTier: string | null; rank: number | null; description: string | null;
  eduType: string | null; eduProvision: string | null; eduConfirmed: string | null; eduRoute: string | null;
  venueId: string | null; source: string; shiftsPosted: number; shiftsCompleted: number; signedUpAt: string | null; createdAt: string;
}
interface Contact { id: string; email: string; firstName: string | null; lastName: string | null; phone: string | null; jobTitle: string | null; repliedAt: string | null; emailStatus: string }
type Edit = Partial<Record<"name" | "domain" | "city" | "area" | "venueType" | "venueCategory" | "cuisine" | "firstLine" | "fitTier" | "description" | "eduType" | "eduProvision" | "eduConfirmed" | "eduRoute", string>>;

export default function CompanyPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const [company, setCompany] = useState<Company | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [timeline, setTimeline] = useState<TimelineItem[]>([]);
  const [edit, setEdit] = useState<Edit>({});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [addingContact, setAddingContact] = useState(false);
  const [sequences, setSequences] = useState<{ id: string; name: string; active: boolean }[]>([]);
  const [seqId, setSeqId] = useState("");
  const [newContact, setNewContact] = useState({ email: "", firstName: "", lastName: "", jobTitle: "", phone: "" });

  async function load() {
    const res = await fetch(`/api/admin/crm/companies/${params.id}`);
    if (!res.ok) return setError(res.status === 404 ? "Company not found." : "Could not load — are you logged in as an admin?");
    const b = await res.json();
    setCompany(b.company); setContacts(b.contacts); setTimeline(b.timeline);
    const c: Company = b.company;
    setEdit({
      name: c.name, domain: c.domain ?? "", city: c.city ?? "", area: c.area ?? "", venueType: c.venueType ?? "", venueCategory: c.venueCategory ?? "",
      cuisine: c.cuisine ?? "", firstLine: c.firstLine ?? "", fitTier: c.fitTier ?? "", description: c.description ?? "",
      eduType: c.eduType ?? "", eduProvision: c.eduProvision ?? "", eduConfirmed: c.eduConfirmed ?? "", eduRoute: c.eduRoute ?? "",
    });
    setDirty(false);
  }
  useEffect(() => {
    fetch("/api/admin/marketing/sequences").then((r) => (r.ok ? r.json() : null)).then((b) => b && setSequences(b.sequences.map((s: { id: string; name: string; active: boolean }) => ({ id: s.id, name: s.name, active: s.active }))));
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [params.id]);

  async function patch(body: object, ok?: string) {
    setBusy(true); setError(null);
    const res = await fetch(`/api/admin/crm/companies/${params.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can change companies." : "Could not save.");
    if (ok) setNotice(ok);
    await load();
  }

  async function post(path: string, body: object) {
    setBusy(true); setError(null);
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    return { ok: res.ok, status: res.status, b };
  }

  async function addNote() {
    const r = await post(`/api/admin/crm/companies/${params.id}`, { note });
    if (!r.ok) return setError(r.status === 403 ? "Only an ops manager or super admin can add notes." : "Could not add the note.");
    setNote(""); await load();
  }

  async function addContact(e: React.FormEvent) {
    e.preventDefault();
    const clean = Object.fromEntries(Object.entries(newContact).filter(([, v]) => v));
    const r = await post("/api/admin/crm/contacts", { ...clean, companyId: params.id });
    if (!r.ok) return setError(r.status === 409 ? "That email is already a contact." : r.status === 403 ? "Only an ops manager or super admin can add contacts." : "Could not add the contact.");
    setAddingContact(false); setNewContact({ email: "", firstName: "", lastName: "", jobTitle: "", phone: "" }); await load();
  }

  async function enrolAll() {
    const r = await post("/api/admin/marketing/sequences/" + seqId, { action: "enrol", companyId: params.id });
    if (!r.ok) return setError(r.status === 403 ? "Only an ops manager or super admin can enrol people." : r.b.error === "nobody_to_enrol" ? "This company has no contacts to enrol." : r.b.error === "no_steps" ? "That sequence has no emails yet." : "Could not enrol them.");
    const skipped = Object.entries((r.b.skipped ?? {}) as Record<string, number>);
    setNotice("Enrolled " + r.b.enrolled + "." + (skipped.length ? " Skipped: " + skipped.map(([k, v]) => v + " (" + k.toLowerCase() + ")").join("; ") + "." : ""));
    setSeqId("");
  }

  async function del() {
    if (!window.confirm(`Delete "${company?.name}" and its notes? Its contacts stay but lose the link. This can't be undone.`)) return;
    const res = await fetch(`/api/admin/crm/companies/${params.id}`, { method: "DELETE" });
    if (res.status === 409) return setError("This venue has signed up to Covered, so it can't be deleted here.");
    if (!res.ok) return setError("Could not delete it.");
    router.push("/admin/crm/companies");
  }

  if (!company) return <div className="page" style={WIDE}><CrmNav /><div className="content">{error ? <p className="mono text-error">{error}</p> : <p className="text-muted">Loading…</p>}</div></div>;

  const f = (k: keyof Edit, label: string, area = false) => (
    <div className="field" key={k}>
      <label>{label}</label>
      {area
        ? <textarea value={edit[k] ?? ""} onChange={(e) => { setEdit({ ...edit, [k]: e.target.value }); setDirty(true); }} style={{ minHeight: "70px" }} />
        : <input value={edit[k] ?? ""} onChange={(e) => { setEdit({ ...edit, [k]: e.target.value }); setDirty(true); }} />}
    </div>
  );
  const education = company.kind === "education";
  const stageOptions = company.venueId ? [] : OUTREACH_STAGES;

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <p style={{ margin: "0 0 6px", fontSize: "12.5px" }}><Link href="/admin/crm/companies">← All companies</Link></p>
        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap", alignItems: "flex-start" }}>
          <div>
            <h1 style={{ fontSize: "24px", margin: 0 }}>{company.name}</h1>
            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "8px", alignItems: "center" }}>
              <StageBadge stage={company.stage} />
              <span className="badge pending" style={{ marginTop: 0 }}>{KIND_LABELS[company.kind]}</span>
              {company.venueId && <span className="badge confirmed" style={{ marginTop: 0 }}>on Covered</span>}
              {company.legalForm === "sole_trader" && <span className="badge rejected" style={{ marginTop: 0 }}>sole trader: no cold email</span>}
            </div>
          </div>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            {company.venueId ? (
              <span className="text-muted" style={{ fontSize: "12.5px", maxWidth: "260px" }}>Stage follows what this venue does in the app.</span>
            ) : (
              <select value={company.stage} disabled={busy} onChange={(e) => patch({ stage: e.target.value }, `Stage set to ${STAGE_LABELS[e.target.value as CrmStageKey]}.`)} style={{ width: "auto" }}>
                {stageOptions.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                {!stageOptions.includes(company.stage) && <option value={company.stage}>{STAGE_LABELS[company.stage]}</option>}
              </select>
            )}
          </div>
        </div>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}

        {company.venueId && (
          <div className="stat-grid" style={{ marginTop: "14px" }}>
            <div className="stat-tile"><div className="stat-label">Signed up</div><div className="stat-value" style={{ fontSize: "16px" }}>{fmtDay(company.signedUpAt)}</div></div>
            <div className="stat-tile"><div className="stat-label">Shifts posted</div><div className="stat-value">{company.shiftsPosted}</div></div>
            <div className="stat-tile"><div className="stat-label">Shifts completed</div><div className="stat-value">{company.shiftsCompleted}</div></div>
          </div>
        )}

        <div className="crm-grid">
          <div>
            <div className="section-title">About</div>
            <div className="card">
              {f("name", "Name")}
              <div className="field">
                <label>Company type (UK email rules)</label>
                <select value={company.legalForm} disabled={busy} onChange={(e) => patch({ legalForm: e.target.value }, "Saved.")}>
                  {Object.entries(LEGAL_FORM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
                <p className="text-muted" style={{ fontSize: "11.5px", margin: "5px 0 0" }}>Cold marketing email can go to limited companies. Sole traders and partnerships need their consent first, so they&apos;re never added to a newsletter from the CRM.</p>
              </div>
              {f("domain", "Website")}
              {f("city", "City")}
              {f("area", "Area")}
              {!education && <>{f("venueType", "Venue type")}{f("venueCategory", "Category")}{f("cuisine", "Cuisine or style")}{f("fitTier", "Fit tier")}{f("firstLine", "Outreach first line", true)}</>}
              {education && <>{f("eduType", "Type of provider")}{f("eduProvision", "Hospitality and catering courses", true)}{f("eduConfirmed", "How well confirmed")}{f("eduRoute", "Best route for outreach", true)}</>}
              {f("description", "Notes about the company", true)}
              <button className="btn primary" disabled={busy || !dirty} onClick={() => patch(edit, "Saved.")}>{dirty ? "Save changes" : "Saved"}</button>
              <p className="text-muted" style={{ fontSize: "11.5px", margin: "10px 0 0" }}>Added {fmtDay(company.createdAt)} · source: {company.source.replace("_", " ")}</p>
            </div>

            <div className="section-title">Contacts ({contacts.length})</div>
            <div className="card">
              {contacts.length === 0 && <p className="text-muted" style={{ fontSize: "13px", margin: 0 }}>No contacts yet. Without an email contact this company can&apos;t be emailed.</p>}
              {contacts.map((c) => (
                <div key={c.id} style={{ padding: "8px 0", borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                  <Link href={`/admin/crm/contacts/${c.id}`} style={{ fontWeight: 600, fontSize: "13.5px" }}>{[c.firstName, c.lastName].filter(Boolean).join(" ") || c.email}</Link>{" "}
                  <EmailStatusBadge status={c.emailStatus} />
                  <div className="text-muted" style={{ fontSize: "12px" }}>{[c.jobTitle, c.email, c.phone].filter(Boolean).join(" · ")}{c.repliedAt ? ` · replied ${fmtDay(c.repliedAt)}` : ""}</div>
                </div>
              ))}
              {addingContact ? (
                <form onSubmit={addContact} style={{ marginTop: "10px", display: "grid", gap: "6px" }}>
                  <input required type="email" placeholder="Email" value={newContact.email} onChange={(e) => setNewContact({ ...newContact, email: e.target.value })} />
                  <div style={{ display: "grid", gap: "6px", gridTemplateColumns: "1fr 1fr" }}>
                    <input placeholder="First name" value={newContact.firstName} onChange={(e) => setNewContact({ ...newContact, firstName: e.target.value })} />
                    <input placeholder="Last name" value={newContact.lastName} onChange={(e) => setNewContact({ ...newContact, lastName: e.target.value })} />
                    <input placeholder="Job title" value={newContact.jobTitle} onChange={(e) => setNewContact({ ...newContact, jobTitle: e.target.value })} />
                    <input placeholder="Phone" value={newContact.phone} onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })} />
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}><button className="btn primary" disabled={busy}>Add contact</button><button type="button" className="btn ghost" onClick={() => setAddingContact(false)}>Cancel</button></div>
                </form>
              ) : (
                <button className="btn ghost" style={{ marginTop: "10px" }} onClick={() => setAddingContact(true)}>+ Add contact</button>
              )}
              {contacts.length > 0 && sequences.length > 0 && (
                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px", borderTop: "1px solid rgba(31,38,35,0.08)", paddingTop: "12px" }}>
                  <select value={seqId} onChange={(e) => setSeqId(e.target.value)} style={{ flex: "1 1 180px" }}>
                    <option value="">Enrol contacts in a sequence…</option>
                    {sequences.map((s) => <option key={s.id} value={s.id}>{s.name}{s.active ? "" : " (off)"}</option>)}
                  </select>
                  <button className="btn primary" disabled={busy || !seqId} onClick={enrolAll}>Enrol</button>
                </div>
              )}
            </div>
            {!company.venueId && <p style={{ marginTop: "18px" }}><button className="dispute-link" onClick={del}>Delete this company</button></p>}
          </div>

          <div>
            <div className="section-title">Follow-up tasks</div>
            <TasksPanel companyId={params.id} />
            <div className="section-title">Notes and activity</div>
            <div className="card">
              <textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note: a call, a visit, something they said…" style={{ minHeight: "70px" }} />
              <button className="btn primary" style={{ marginTop: "8px" }} disabled={busy || !note.trim()} onClick={addNote}>Add note</button>
            </div>
            <div className="card"><Timeline items={timeline} /></div>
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
