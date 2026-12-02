"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CrmNav, StageBadge, WIDE } from "../crm-ui";
import { KIND_LABELS, LEGAL_FORM_LABELS, OUTREACH_STAGES, STAGES, STAGE_LABELS, type LegalFormKey } from "@/lib/crm-constants";

interface Row {
  id: string; name: string; kind: "venue" | "education"; stage: string; legalForm: LegalFormKey;
  area: string | null; venueType: string | null; fitTier: string | null; venueId: string | null; contacts: number;
}
interface Options { areas: string[]; venueTypes: string[]; fitTiers: string[] }
interface Filters { search: string; kind: string; stage: string; area: string; venueType: string; fitTier: string; legalForm: string; hasEmail: string }
const EMPTY: Filters = { search: "", kind: "", stage: "", area: "", venueType: "", fitTier: "", legalForm: "", hasEmail: "" };

function toQuery(f: Filters, page: number) {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => v && p.set(k, v));
  if (page > 1) p.set("page", String(page));
  return p.toString();
}

export default function CompaniesPage() {
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [applied, setApplied] = useState<Filters | null>(null);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [options, setOptions] = useState<Options>({ areas: [], venueTypes: [], fitTiers: [] });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newCo, setNewCo] = useState({ name: "", kind: "venue", area: "", email: "" });

  // Start from the address's filters (the overview links here with a stage).
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const f = { ...EMPTY };
    (Object.keys(EMPTY) as (keyof Filters)[]).forEach((k) => { f[k] = sp.get(k) ?? ""; });
    setFilters(f);
    setApplied(f);
  }, []);

  const load = useCallback(async (f: Filters, p: number) => {
    setError(null);
    const res = await fetch(`/api/admin/crm/companies?${toQuery(f, p)}`);
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    const b = await res.json();
    setRows(b.rows); setTotal(b.total); setPageSize(b.pageSize); setOptions(b.options);
    setSelected(new Set());
  }, []);

  useEffect(() => {
    if (applied) load(applied, page);
  }, [applied, page, load]);

  const set = (k: keyof Filters) => (v: string) => setFilters((f) => ({ ...f, [k]: v }));
  const apply = (e?: React.FormEvent) => { e?.preventDefault(); setPage(1); setApplied({ ...filters }); };
  const clear = () => { setFilters(EMPTY); setPage(1); setApplied(EMPTY); };

  async function bulk(body: { stage?: string; legalForm?: string }, label: string) {
    if (selected.size === 0) return;
    setBusy(true); setError(null);
    const res = await fetch("/api/admin/crm/companies/bulk", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: [...selected], ...body }) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can change companies." : "Could not update.");
    setNotice(`${label}: ${b.updated} updated${body.stage && b.updated < selected.size ? " (signed-up venues follow what they do in the app, so their stage wasn't changed)" : ""}.`);
    if (applied) await load(applied, page);
  }

  async function saveList() {
    const name = window.prompt("Name this list (it keeps matching these filters as companies change):");
    if (!name?.trim() || !applied) return;
    const filter = {
      ...(applied.search ? { search: applied.search } : {}), ...(applied.kind ? { kind: applied.kind } : {}),
      ...(applied.stage ? { stages: applied.stage.split(",") } : {}), ...(applied.area ? { area: applied.area } : {}),
      ...(applied.venueType ? { venueType: applied.venueType } : {}), ...(applied.fitTier ? { fitTier: applied.fitTier } : {}),
      ...(applied.legalForm ? { legalForm: applied.legalForm } : {}), ...(applied.hasEmail ? { hasEmail: applied.hasEmail === "yes" } : {}),
    };
    const res = await fetch("/api/admin/crm/lists", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, filter }) });
    setNotice(res.ok ? `Saved the list "${name}". Find it under Lists.` : null);
    if (!res.ok) setError(res.status === 403 ? "Only an ops manager or super admin can save lists." : "Could not save the list.");
  }

  async function addCompany(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    const res = await fetch("/api/admin/crm/companies", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...newCo, email: newCo.email || undefined, area: newCo.area || undefined }) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can add companies." : "Could not add the company.");
    window.location.href = `/admin/crm/companies/${b.company.id}`;
  }

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const allOnPage = rows && rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>Companies <span className="text-muted" style={{ fontSize: "14px", fontWeight: 400 }}>{rows ? `(${total})` : ""}</span></h1>
          {!adding && <button className="btn primary" onClick={() => setAdding(true)}>+ Add company</button>}
        </div>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}

        {adding && (
          <form className="card" onSubmit={addCompany}>
            <div style={{ display: "grid", gap: "8px", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))" }}>
              <div className="field" style={{ margin: 0 }}><label>Name</label><input required value={newCo.name} onChange={(e) => setNewCo({ ...newCo, name: e.target.value })} /></div>
              <div className="field" style={{ margin: 0 }}><label>Type</label>
                <select value={newCo.kind} onChange={(e) => setNewCo({ ...newCo, kind: e.target.value })}><option value="venue">Venue</option><option value="education">College</option></select></div>
              <div className="field" style={{ margin: 0 }}><label>Area (optional)</label><input value={newCo.area} onChange={(e) => setNewCo({ ...newCo, area: e.target.value })} /></div>
              <div className="field" style={{ margin: 0 }}><label>Contact email (optional)</label><input type="email" value={newCo.email} onChange={(e) => setNewCo({ ...newCo, email: e.target.value })} /></div>
            </div>
            <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
              <button className="btn primary" disabled={busy}>Add</button>
              <button type="button" className="btn ghost" onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </form>
        )}

        <form className="card" onSubmit={apply} style={{ marginTop: "12px" }}>
          <div style={{ display: "grid", gap: "8px", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))" }}>
            <input placeholder="Search name, area, email…" value={filters.search} onChange={(e) => set("search")(e.target.value)} style={{ gridColumn: "span 2" }} />
            <select value={filters.kind} onChange={(e) => set("kind")(e.target.value)}><option value="">All types</option>{Object.entries(KIND_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select value={filters.stage} onChange={(e) => set("stage")(e.target.value)}><option value="">Any stage</option>{STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}</select>
            <select value={filters.area} onChange={(e) => set("area")(e.target.value)}><option value="">Any area</option>{options.areas.map((a) => <option key={a}>{a}</option>)}</select>
            <select value={filters.venueType} onChange={(e) => set("venueType")(e.target.value)}><option value="">Any venue type</option>{options.venueTypes.map((a) => <option key={a}>{a}</option>)}</select>
            <select value={filters.fitTier} onChange={(e) => set("fitTier")(e.target.value)}><option value="">Any fit</option>{options.fitTiers.map((a) => <option key={a}>{a}</option>)}</select>
            <select value={filters.legalForm} onChange={(e) => set("legalForm")(e.target.value)}><option value="">Any company type</option>{Object.entries(LEGAL_FORM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select value={filters.hasEmail} onChange={(e) => set("hasEmail")(e.target.value)}><option value="">Email or not</option><option value="yes">Has an email contact</option><option value="no">No email contact</option></select>
          </div>
          <div style={{ display: "flex", gap: "8px", marginTop: "10px", flexWrap: "wrap" }}>
            <button className="btn primary">Apply filters</button>
            <button type="button" className="btn ghost" onClick={clear}>Clear</button>
            <button type="button" className="btn ghost" onClick={saveList}>Save as a list…</button>
          </div>
        </form>

        {selected.size > 0 && (
          <div className="card" style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center" }}>
            <strong style={{ fontSize: "13px" }}>{selected.size} selected</strong>
            <select disabled={busy} defaultValue="" onChange={(e) => { if (e.target.value) { bulk({ stage: e.target.value }, `Stage set to ${STAGE_LABELS[e.target.value as keyof typeof STAGE_LABELS]}`); e.target.value = ""; } }} style={{ width: "auto" }}>
              <option value="">Set stage…</option>{OUTREACH_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
            </select>
            <select disabled={busy} defaultValue="" onChange={(e) => { if (e.target.value) { bulk({ legalForm: e.target.value }, `Marked as ${LEGAL_FORM_LABELS[e.target.value as LegalFormKey]}`); e.target.value = ""; } }} style={{ width: "auto" }}>
              <option value="">Set company type…</option>{Object.entries(LEGAL_FORM_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <button className="btn ghost" onClick={() => setSelected(new Set())}>Clear selection</button>
          </div>
        )}

        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: "13px", borderCollapse: "collapse", minWidth: "760px" }}>
            <thead>
              <tr style={{ textAlign: "left" }}>
                <th style={{ padding: "10px 8px 10px 14px", width: "28px" }}>
                  <input type="checkbox" checked={Boolean(allOnPage)} onChange={(e) => setSelected(e.target.checked && rows ? new Set(rows.map((r) => r.id)) : new Set())} style={{ width: "auto" }} />
                </th>
                <th style={{ padding: "10px 8px" }}>Company</th><th style={{ padding: "10px 8px" }}>Stage</th><th style={{ padding: "10px 8px" }}>Area</th>
                <th style={{ padding: "10px 8px" }}>Type</th><th style={{ padding: "10px 8px" }}>Company type</th><th style={{ padding: "10px 14px 10px 8px" }}>Contacts</th>
              </tr>
            </thead>
            <tbody>
              {rows === null ? (
                <tr><td colSpan={7} style={{ padding: "14px" }} className="text-muted">Loading…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: "14px" }} className="text-muted">No companies match. {total === 0 && !applied?.search ? "If this is a new CRM, import your HubSpot data first." : ""}</td></tr>
              ) : rows.map((r) => (
                <tr key={r.id} style={{ borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                  <td style={{ padding: "8px 8px 8px 14px" }}>
                    <input type="checkbox" checked={selected.has(r.id)} style={{ width: "auto" }} onChange={(e) => setSelected((s) => { const n = new Set(s); e.target.checked ? n.add(r.id) : n.delete(r.id); return n; })} />
                  </td>
                  <td style={{ padding: "8px" }}>
                    <Link href={`/admin/crm/companies/${r.id}`} style={{ fontWeight: 600 }}>{r.name}</Link>
                    {r.venueId && <span className="badge confirmed" style={{ marginTop: 0, marginLeft: "6px" }}>on Covered</span>}
                  </td>
                  <td style={{ padding: "8px" }}><StageBadge stage={r.stage} /></td>
                  <td style={{ padding: "8px" }}>{r.area ?? ""}</td>
                  <td style={{ padding: "8px" }}>{r.kind === "education" ? "College" : r.venueType ?? ""}</td>
                  <td style={{ padding: "8px" }} className={r.legalForm === "sole_trader" ? "text-error" : "text-muted"}>{LEGAL_FORM_LABELS[r.legalForm]}</td>
                  <td style={{ padding: "8px 14px 8px 8px" }}>{r.contacts}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <div style={{ display: "flex", gap: "8px", alignItems: "center", justifyContent: "center" }}>
            <button className="btn ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Previous</button>
            <span className="text-muted" style={{ fontSize: "12.5px" }}>Page {page} of {pages}</span>
            <button className="btn ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next →</button>
          </div>
        )}
      </div>
    </div>
  );
}
