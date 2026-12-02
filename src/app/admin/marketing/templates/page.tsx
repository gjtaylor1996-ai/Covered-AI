"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MarketingNav } from "../marketing-nav";

interface Row { id: string; name: string; subject: string; updatedAt: string; kind: "builder" | "html"; usedBy: number }

export default function TemplatesPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"builder" | "html">("builder");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ name: "", subject: "", html: "" });

  async function load() {
    const res = await fetch("/api/admin/marketing/templates");
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    setRows((await res.json()).templates);
  }
  useEffect(() => {
    load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setProblems([]);
    const res = await fetch("/api/admin/marketing/templates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: form.name, subject: form.subject, ...(mode === "html" ? { html: form.html } : {}) }),
    });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      if (b.problems) return setProblems(b.problems);
      return setError(b.error === "needs_ops_manager" ? "Only an ops manager or super admin can create emails." : "Could not create the email.");
    }
    router.push(`/admin/marketing/templates/${b.template.id}`);
  }

  return (
    <div className="page">
      <MarketingNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>Emails</h1>
          {!open && <button className="btn primary" onClick={() => setOpen(true)}>+ New email</button>}
        </div>
        <p className="text-muted" style={{ fontSize: "13px" }}>Reusable emails for automations, sequences and newsletters.</p>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {open && (
          <form className="card" onSubmit={create}>
            <div className="radio-row" style={{ marginBottom: "12px" }}>
              <label><input type="radio" checked={mode === "builder"} onChange={() => setMode("builder")} /> Build with blocks</label>
              <label><input type="radio" checked={mode === "html"} onChange={() => setMode("html")} /> Paste HTML</label>
            </div>
            <div className="field">
              <label>Name (only you see this)</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. Venue: post your first shift" />
            </div>
            <div className="field">
              <label>Subject line</label>
              <input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Ready to post your first shift, {{venue_name}}?" />
            </div>
            {mode === "html" && (
              <div className="field">
                <label>Email HTML</label>
                <textarea required value={form.html} onChange={(e) => setForm({ ...form, html: e.target.value })} style={{ minHeight: "160px", fontFamily: "'IBM Plex Mono', monospace", fontSize: "11.5px" }} />
                <p className="text-muted" style={{ fontSize: "12px", margin: "6px 0 0" }}>Must include an unsubscribe link: <code>href=&quot;{"{{unsubscribe_url}}"}&quot;</code>.</p>
              </div>
            )}
            {problems.map((p) => <p key={p} className="mono text-error" style={{ fontSize: "12.5px" }}>{p}</p>)}
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? "Creating…" : mode === "builder" ? "Create and open the builder" : "Create"}</button>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        )}

        {rows === null ? (
          <p className="text-muted">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-muted">No emails yet. Create one, or add the starter set from the Overview tab.</p>
        ) : (
          rows.map((t) => (
            <Link key={t.id} href={`/admin/marketing/templates/${t.id}`} className="card" style={{ display: "block", textDecoration: "none", color: "inherit" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14.5px" }}>{t.name}</div>
                  <div className="text-muted" style={{ fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.subject}</div>
                </div>
                <span className="badge pending" style={{ marginTop: 0, flexShrink: 0 }}>{t.kind === "builder" ? "blocks" : "html"}</span>
              </div>
              <div className="text-muted" style={{ fontSize: "12px", marginTop: "6px" }}>
                {t.usedBy ? `Used in ${t.usedBy} automation or sequence step${t.usedBy === 1 ? "" : "s"} · ` : ""}Edited {new Date(t.updatedAt).toLocaleDateString("en-GB")}
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
