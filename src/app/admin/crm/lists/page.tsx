"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CrmNav, StageBadge, WIDE } from "../crm-ui";
import { LEGAL_FORM_LABELS, STAGE_LABELS, type LegalFormKey } from "@/lib/crm-constants";

interface ListRow { id: string; name: string; filter: Record<string, unknown>; companies: number; contacts: number }
interface Members { list: { id: string; name: string }; total: number; companies: { id: string; name: string; stage: string; area: string | null; legalForm: LegalFormKey; contacts: number }[] }

function describe(f: Record<string, unknown>): string {
  const parts: string[] = [];
  if (f.kind) parts.push(f.kind === "education" ? "colleges" : "venues");
  if (Array.isArray(f.stages) && f.stages.length) parts.push(`stage: ${f.stages.map((s: string) => STAGE_LABELS[s as keyof typeof STAGE_LABELS] ?? s).join(", ")}`);
  if (f.area) parts.push(`area: ${f.area}`);
  if (f.venueType) parts.push(`type: ${f.venueType}`);
  if (f.fitTier) parts.push(`fit: ${f.fitTier}`);
  if (f.legalForm) parts.push(String(LEGAL_FORM_LABELS[f.legalForm as LegalFormKey] ?? f.legalForm).toLowerCase());
  if (f.hasEmail === true) parts.push("has an email contact");
  if (f.hasEmail === false) parts.push("no email contact");
  if (f.search) parts.push(`search: "${f.search}"`);
  return parts.length ? parts.join(" · ") : "all companies";
}

export default function ListsPage() {
  const [lists, setLists] = useState<ListRow[] | null>(null);
  const [open, setOpen] = useState<Members | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/admin/crm/lists");
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    setLists((await res.json()).lists);
  }
  useEffect(() => { load(); }, []);

  async function show(id: string) {
    const res = await fetch(`/api/admin/crm/lists/${id}`);
    if (res.ok) setOpen(await res.json());
  }
  async function del(l: ListRow) {
    if (!window.confirm(`Delete the list "${l.name}"? The companies stay; only the saved filter goes.`)) return;
    const res = await fetch(`/api/admin/crm/lists/${l.id}`, { method: "DELETE" });
    if (!res.ok) return setError(res.status === 403 ? "Only an ops manager or super admin can delete lists." : "Could not delete it.");
    setOpen(null); await load();
  }

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <h1 style={{ fontSize: "22px", margin: "0 0 6px" }}>Lists</h1>
        <p className="text-muted why-box" style={{ marginTop: 0 }}>
          A list is a saved set of filters that keeps matching as companies change (for example &quot;Prospect venues in Shoreditch&quot;). Make one from
          the Companies page with &quot;Save as a list&quot;. A newsletter can then take its recipients from a list, leaving out sole traders,
          companies marked &quot;not a fit&quot; and anyone on the do-not-email list.
        </p>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {lists === null ? <p className="text-muted">Loading…</p> : lists.length === 0 ? (
          <p className="text-muted">No lists yet. Filter the <Link href="/admin/crm/companies">Companies</Link> table, then choose &quot;Save as a list&quot;.</p>
        ) : lists.map((l) => (
          <div key={l.id} className="card">
            <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: "14.5px" }}>{l.name}</div>
                <div className="text-muted" style={{ fontSize: "12px" }}>{describe(l.filter)}</div>
                <div style={{ fontSize: "13px", marginTop: "6px" }}>{l.companies} companies · {l.contacts} email contacts</div>
              </div>
              <div style={{ display: "flex", gap: "8px", alignItems: "flex-start" }}>
                <button className="btn ghost" onClick={() => show(l.id)}>View</button>
                <button className="btn ghost" onClick={() => del(l)}>Delete</button>
              </div>
            </div>
            {open?.list.id === l.id && (
              <div style={{ marginTop: "12px", borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                {open.companies.map((c) => (
                  <div key={c.id} style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", padding: "7px 0", fontSize: "13px", borderBottom: "1px solid rgba(31,38,35,0.06)" }}>
                    <Link href={`/admin/crm/companies/${c.id}`} style={{ fontWeight: 600 }}>{c.name}</Link>
                    <StageBadge stage={c.stage} />
                    <span className="text-muted">{c.area ?? ""}</span>
                    {c.legalForm === "sole_trader" && <span className="badge rejected" style={{ marginTop: 0 }}>sole trader</span>}
                    <span className="text-muted" style={{ marginLeft: "auto" }}>{c.contacts} contact{c.contacts === 1 ? "" : "s"}</span>
                  </div>
                ))}
                {open.total > open.companies.length && <p className="text-muted" style={{ fontSize: "12px" }}>Showing the first {open.companies.length} of {open.total}.</p>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
