"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";

interface Stats {
  total: number;
  sent: number;
  queued: number;
  opened: number;
  clicked: number;
  unsubscribed: number;
  openRate: number;
  clickRate: number;
}
interface CampaignRow {
  id: string;
  name: string;
  subject: string;
  status: "draft" | "sending" | "sent";
  createdAt: string;
  firstSentAt: string | null;
  stats: Stats;
}
interface Sending {
  configured: boolean;
  from: string | null;
  dailyLimit: number;
  remainingToday: number;
}

const STATUS_BADGE: Record<string, string> = { draft: "pending", sending: "pending", sent: "confirmed" };

export default function AdminNewslettersPage() {
  const router = useRouter();
  const [campaigns, setCampaigns] = useState<CampaignRow[] | null>(null);
  const [sending, setSending] = useState<Sending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "", subject: "", html: "" });

  async function load() {
    const res = await fetch("/api/admin/newsletters");
    if (!res.ok) {
      setError("Could not load newsletters — are you logged in as an admin?");
      return;
    }
    const body = await res.json();
    setCampaigns(body.campaigns);
    setSending(body.sending);
  }

  useEffect(() => {
    load();
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setProblems([]);
    const res = await fetch("/api/admin/newsletters", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      if (body.problems) setProblems(body.problems);
      else setError(body.error === "needs_ops_manager" ? "Only an ops manager or super admin can create newsletters." : "Could not create the newsletter.");
      return;
    }
    router.push(`/admin/newsletters/${body.campaign.id}`);
  }

  async function loadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const html = await file.text();
    setForm((f) => ({ ...f, html }));
    e.target.value = "";
  }

  return (
    <div className="page">
      <AppHeader links={[{ href: "/admin", label: "Admin" }, { href: "/admin/marketing", label: "Marketing" }]} />
      <div className="content">
        <h1 style={{ fontSize: "22px", marginBottom: "8px" }}>Newsletters</h1>
        <p className="text-muted why-box" style={{ marginTop: 0 }}>
          Venue newsletters sent from Covered through Resend, with open and click tracking. Every email has a one-click
          unsubscribe, and anyone who unsubscribes, bounces or reports spam is never emailed again. Recipients come from a
          HubSpot list or a pasted list.
        </p>

        {sending && (
          <div className="card" style={{ fontSize: "13px" }}>
            {sending.configured ? (
              <>
                Sending as <strong>{sending.from}</strong> · <strong>{sending.remainingToday}</strong> of {sending.dailyLimit} emails
                left in the last 24 hours
              </>
            ) : (
              <span className="text-error">
                Sending isn&apos;t set up yet: add RESEND_API_KEY and NEWSLETTER_FROM (a sender on your verified domain) in
                Vercel. You can still create newsletters and import recipients.
              </span>
            )}
          </div>
        )}

        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "18px 0 8px" }}>
          <div className="section-title" style={{ margin: 0 }}>Campaigns</div>
          {!open && (
            <button className="btn primary" onClick={() => setOpen(true)}>+ New newsletter</button>
          )}
        </div>

        {open && (
          <form className="card" onSubmit={create}>
            <div className="field">
              <label>Name (only you see this)</label>
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="e.g. London pilot launch" />
            </div>
            <div className="field">
              <label>Subject line</label>
              <input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Every shift, covered: join the London pilot" />
            </div>
            <div className="field">
              <label>Email HTML</label>
              <textarea
                required
                value={form.html}
                onChange={(e) => setForm({ ...form, html: e.target.value })}
                placeholder="Paste the newsletter HTML, or load the file below"
                style={{ minHeight: "180px", fontFamily: "'IBM Plex Mono', monospace", fontSize: "11.5px" }}
              />
              <input type="file" accept=".html,.htm,.txt" onChange={loadFile} style={{ marginTop: "8px" }} />
            </div>
            <p className="text-muted" style={{ fontSize: "12px", margin: "0 0 12px" }}>
              Use <code>{"{{venue_greeting}}"}</code> for &quot;Hi team at [venue],&quot;, <code>{"{{first_line_paragraph}}"}</code> for
              the venue&apos;s outreach first line, <code>{"{{postal_address}}"}</code>, and <code>{"{{unsubscribe_url}}"}</code> (required).
              Links are tracked automatically.
            </p>
            {problems.map((p) => (
              <p key={p} className="mono text-error" style={{ fontSize: "12.5px" }}>{p}</p>
            ))}
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? "Creating…" : "Create draft"}</button>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        )}

        {campaigns === null ? (
          <p className="text-muted">Loading…</p>
        ) : campaigns.length === 0 ? (
          <p className="text-muted">No newsletters yet.</p>
        ) : (
          campaigns.map((c) => (
            <Link key={c.id} href={`/admin/newsletters/${c.id}`} className="card" style={{ display: "block", textDecoration: "none", color: "inherit" }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", alignItems: "center" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "14.5px" }}>{c.name}</div>
                  <div className="text-muted" style={{ fontSize: "12px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.subject}</div>
                </div>
                <span className={`badge ${STATUS_BADGE[c.status]}`} style={{ marginTop: 0 }}>{c.status}</span>
              </div>
              <div className="text-muted" style={{ fontSize: "12.5px", marginTop: "8px" }}>
                {c.stats.sent} sent{c.stats.queued ? ` · ${c.stats.queued} queued` : ""} · {c.stats.openRate}% opened ·{" "}
                {c.stats.clickRate}% clicked · {c.stats.unsubscribed} unsubscribed
              </div>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
