"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MarketingNav } from "./marketing-nav";

interface Overview {
  last30: { sent: number; newslettersSent: number; automationsSent: number; openRate: number; clickRate: number; unsubscribed: number };
  counts: { templates: number; automations: number; activeAutomations: number; campaigns: number; suppressed: number };
  sending: { configured: boolean; from: string | null; dailyLimit: number; remainingToday: number };
}

export default function MarketingOverviewPage() {
  const [d, setD] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/marketing/overview");
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    setD(await res.json());
  }
  useEffect(() => {
    load();
  }, []);

  async function addStarters() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/marketing/starter", { method: "POST" });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(b.error === "needs_ops_manager" ? "Only an ops manager or super admin can do that." : "Could not add the starter set.");
    setNotice(b.created ? `Added ${b.created} automations with ready-written emails. They're all switched off: check the wording, then switch on the ones you want.` : "The starter automations are already there.");
    await load();
  }

  return (
    <div className="page">
      <MarketingNav />
      <div className="content">
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}
        {!d ? (
          <p className="text-muted">Loading…</p>
        ) : (
          <>
            <div className="card" style={{ fontSize: "13px" }}>
              {d.sending.configured ? (
                <>Sending as <strong>{d.sending.from}</strong> · <strong>{d.sending.remainingToday}</strong> of {d.sending.dailyLimit} emails left in the last 24 hours (newsletters and automations share this)</>
              ) : (
                <span className="text-error">Sending isn&apos;t set up yet: add RESEND_API_KEY and NEWSLETTER_FROM in Vercel. You can still build emails and set up automations.</span>
              )}
            </div>

            <div className="section-title">Last 30 days</div>
            <div className="stat-grid">
              <div className="stat-tile"><div className="stat-label">Emails sent</div><div className="stat-value">{d.last30.sent}</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{d.last30.newslettersSent} newsletter · {d.last30.automationsSent} automated</div></div>
              <div className="stat-tile"><div className="stat-label">Opened</div><div className="stat-value">{d.last30.openRate}%</div></div>
              <div className="stat-tile"><div className="stat-label">Clicked</div><div className="stat-value">{d.last30.clickRate}%</div></div>
              <div className="stat-tile"><div className="stat-label">Unsubscribed</div><div className="stat-value">{d.last30.unsubscribed}</div><div className="text-muted" style={{ fontSize: "11.5px" }}>{d.counts.suppressed} on the do-not-email list</div></div>
            </div>

            <div className="section-title">Set up</div>
            <div className="admin-hub-grid">
              <Link href="/admin/marketing/templates" className="admin-hub-card">
                <div className="admin-hub-card-title">Emails ({d.counts.templates})</div>
                <p className="admin-hub-card-desc">Build emails from blocks in the Covered design, preview them, and send yourself a test.</p>
              </Link>
              <Link href="/admin/marketing/automations" className="admin-hub-card">
                <div className="admin-hub-card-title">Automations ({d.counts.activeAutomations} on)</div>
                <p className="admin-hub-card-desc">Emails that go out by themselves, once per person, when a venue or worker gets stuck.</p>
              </Link>
              <Link href="/admin/marketing/sequences" className="admin-hub-card">
                <div className="admin-hub-card-title">Sequences</div>
                <p className="admin-hub-card-desc">An intro and follow-ups to CRM contacts, stopping when someone replies, unsubscribes or signs up.</p>
              </Link>
              <Link href="/admin/newsletters" className="admin-hub-card">
                <div className="admin-hub-card-title">Newsletters ({d.counts.campaigns})</div>
                <p className="admin-hub-card-desc">One-off sends to a HubSpot list or pasted list, in batches.</p>
              </Link>
            </div>

            {d.counts.automations === 0 && (
              <div className="card" style={{ marginTop: "16px" }}>
                <div style={{ fontWeight: 600, fontSize: "14px" }}>Start with the ready-made automations</div>
                <p className="text-muted" style={{ fontSize: "13px", margin: "6px 0 12px" }}>
                  Six automations with emails already written: venue hasn&apos;t finished setting up, hasn&apos;t posted a shift, or has gone quiet;
                  worker hasn&apos;t finished their profile, verification or payouts. All start switched off.
                </p>
                <button className="btn primary" disabled={busy} onClick={addStarters}>{busy ? "Adding…" : "Add the starter set"}</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
