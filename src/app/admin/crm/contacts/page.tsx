"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { CrmNav, EmailStatusBadge, WIDE, fmtDay } from "../crm-ui";

interface Row {
  id: string; email: string; firstName: string | null; lastName: string | null; repliedAt: string | null; emailStatus: string;
  company: { id: string; name: string } | null;
}

export default function ContactsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(50);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [applied, setApplied] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (s: string, p: number) => {
    const q = new URLSearchParams(); if (s) q.set("search", s); if (p > 1) q.set("page", String(p));
    const res = await fetch(`/api/admin/crm/contacts?${q}`);
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    const b = await res.json(); setRows(b.rows); setTotal(b.total); setPageSize(b.pageSize);
  }, []);
  useEffect(() => { load(applied, page); }, [applied, page, load]);
  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <h1 style={{ fontSize: "22px", margin: "0 0 10px" }}>Contacts <span className="text-muted" style={{ fontSize: "14px", fontWeight: 400 }}>{rows ? `(${total})` : ""}</span></h1>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        <form onSubmit={(e) => { e.preventDefault(); setPage(1); setApplied(search); }} style={{ display: "flex", gap: "8px", marginBottom: "12px" }}>
          <input placeholder="Search email, name or company…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn primary">Search</button>
        </form>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", fontSize: "13px", borderCollapse: "collapse", minWidth: "560px" }}>
            <thead><tr style={{ textAlign: "left" }}><th style={{ padding: "10px 14px" }}>Contact</th><th style={{ padding: "10px 8px" }}>Company</th><th style={{ padding: "10px 8px" }}>Email status</th><th style={{ padding: "10px 14px 10px 8px" }}>Replied</th></tr></thead>
            <tbody>
              {rows === null ? <tr><td colSpan={4} style={{ padding: "14px" }} className="text-muted">Loading…</td></tr>
                : rows.length === 0 ? <tr><td colSpan={4} style={{ padding: "14px" }} className="text-muted">No contacts found.</td></tr>
                : rows.map((r) => (
                  <tr key={r.id} style={{ borderTop: "1px solid rgba(31,38,35,0.08)" }}>
                    <td style={{ padding: "8px 14px" }}>
                      <Link href={`/admin/crm/contacts/${r.id}`} style={{ fontWeight: 600 }}>{[r.firstName, r.lastName].filter(Boolean).join(" ") || r.email}</Link>
                      {(r.firstName || r.lastName) && <div className="text-muted" style={{ fontSize: "12px" }}>{r.email}</div>}
                    </td>
                    <td style={{ padding: "8px" }}>{r.company ? <Link href={`/admin/crm/companies/${r.company.id}`}>{r.company.name}</Link> : <span className="text-muted">none</span>}</td>
                    <td style={{ padding: "8px" }}><EmailStatusBadge status={r.emailStatus} />{r.emailStatus === "ok" && <span className="text-muted">can email</span>}</td>
                    <td style={{ padding: "8px 14px 8px 8px" }}>{fmtDay(r.repliedAt)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {pages > 1 && (
          <div style={{ display: "flex", gap: "8px", alignItems: "center", justifyContent: "center", marginTop: "12px" }}>
            <button className="btn ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Previous</button>
            <span className="text-muted" style={{ fontSize: "12.5px" }}>Page {page} of {pages}</span>
            <button className="btn ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next →</button>
          </div>
        )}
      </div>
    </div>
  );
}
