"use client";

import { useEffect, useState } from "react";
import { CONTACT_EMAIL } from "@/lib/contact";

interface Reference {
  id: string;
  status: "awaiting_referee" | "awaiting_review" | "approved" | "not_approved" | "expired";
  refereeName: string;
  businessName: string;
  workerRoleThere: string;
  period: string;
  deliveredBy: "email" | "link";
}

const STATUS: Record<Reference["status"], { label: string; badge: string }> = {
  awaiting_referee: { label: "waiting for reply", badge: "pending" },
  awaiting_review: { label: "being checked", badge: "pending" },
  approved: { label: "approved", badge: "confirmed" },
  not_approved: { label: "not added", badge: "rejected" },
  expired: { label: "link expired", badge: "rejected" },
};

const ERRORS: Record<string, string> = {
  contact_required: "Add an email address or a phone number for your referee.",
  own_email: "That's your own email address. Use your manager's.",
  too_many_open: "You already have 3 references waiting. Wait for one to come back first.",
  limit_reached: `You've reached the limit for references. Email ${CONTACT_EMAIL} if you need another.`,
};

export function ReferencesPanel() {
  const [refs, setRefs] = useState<Reference[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; name: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [form, setForm] = useState({
    refereeName: "",
    refereeEmail: "",
    refereePhone: "",
    businessName: "",
    workerRoleThere: "",
    period: "",
  });

  async function load() {
    const res = await fetch("/api/workers/me/references");
    if (res.ok) setRefs((await res.json()).references);
  }

  useEffect(() => {
    load();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setLink(null);
    const res = await fetch("/api/workers/me/references", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(form),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(ERRORS[body.error] ?? "Could not send the request. Check the details and try again.");
      return;
    }
    if (body.link) setLink({ url: body.link, name: form.refereeName });
    setForm({ refereeName: "", refereeEmail: "", refereePhone: "", businessName: "", workerRoleThere: "", period: "" });
    setOpen(false);
    await load();
  }

  async function withdraw(id: string) {
    setBusy(true);
    await fetch(`/api/workers/me/references/${id}`, { method: "DELETE" });
    setBusy(false);
    await load();
  }

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  if (refs === null) return null;
  const approved = refs.some((r) => r.status === "approved");
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <section>
      <div className="card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <div style={{ fontWeight: 600, fontSize: "13.5px" }}>References</div>
          {approved && <span className="badge confirmed" style={{ marginTop: 0 }}>✓ Referenced</span>}
        </div>
        <p className="text-muted" style={{ fontSize: "12.5px", margin: "6px 0 10px" }}>
          New to Covered? Ask a past manager to confirm you turned up reliably. Once we&apos;ve checked it, venues see a
          &quot;Referenced&quot; badge next to your name. They never see who gave it or where you worked. It doesn&apos;t
          change your reliability score, which only comes from shifts on Covered.
        </p>

        {link && (
          <div className="why-box" style={{ marginBottom: "10px" }}>
            Send this link to {link.name} (by text, WhatsApp or email). It works once and expires in 14 days:
            <div className="mono" style={{ fontSize: "11.5px", wordBreak: "break-all", margin: "8px 0" }}>{link.url}</div>
            <button type="button" className="btn ghost" onClick={copyLink}>{copied ? "Copied" : "Copy link"}</button>
            <div className="text-muted" style={{ fontSize: "11.5px", marginTop: "8px" }}>
              We may phone the business to confirm before adding the badge.
            </div>
          </div>
        )}

        {refs.map((r) => (
          <div key={r.id} className="doc-card" style={{ marginBottom: "8px" }}>
            <div style={{ minWidth: 0 }}>
              <div className="doc-name">{r.refereeName}, {r.businessName}</div>
              <div className="doc-sub">{r.workerRoleThere} · {r.period}</div>
            </div>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexShrink: 0 }}>
              <span className={`badge ${STATUS[r.status].badge}`} style={{ marginTop: 0 }}>{STATUS[r.status].label}</span>
              {r.status !== "not_approved" && (
                <button type="button" className="btn ghost" disabled={busy} onClick={() => withdraw(r.id)}>
                  {r.status === "approved" ? "Remove" : "Cancel"}
                </button>
              )}
            </div>
          </div>
        ))}

        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {open ? (
          <form onSubmit={submit} style={{ marginTop: "10px" }}>
            <div className="field">
              <label>Manager&apos;s name</label>
              <input required minLength={2} value={form.refereeName} onChange={set("refereeName")} />
            </div>
            <div className="field">
              <label>Where you worked together</label>
              <input required minLength={2} placeholder="e.g. The Crown, Islington" value={form.businessName} onChange={set("businessName")} />
            </div>
            <div className="field">
              <label>Your role there</label>
              <input required minLength={2} placeholder="e.g. Bartender" value={form.workerRoleThere} onChange={set("workerRoleThere")} />
            </div>
            <div className="field">
              <label>When</label>
              <input required minLength={2} placeholder="e.g. 2023 to 2025" value={form.period} onChange={set("period")} />
            </div>
            <div className="field">
              <label>Their work email</label>
              <input type="email" value={form.refereeEmail} onChange={set("refereeEmail")} />
            </div>
            <div className="field">
              <label>Their phone (or the venue&apos;s)</label>
              <input type="tel" value={form.refereePhone} onChange={set("refereePhone")} />
            </div>
            <p className="text-muted" style={{ fontSize: "11.5px", margin: "0 0 10px" }}>
              Give at least one. Only ask someone who managed you and is happy to be contacted.
            </p>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="submit" className="btn primary" disabled={busy}>{busy ? "Sending…" : "Ask for reference"}</button>
              <button type="button" className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </form>
        ) : (
          <button type="button" className="btn ghost" style={{ marginTop: "6px" }} onClick={() => { setOpen(true); setError(null); }}>
            + Ask a past manager
          </button>
        )}
      </div>
    </section>
  );
}
