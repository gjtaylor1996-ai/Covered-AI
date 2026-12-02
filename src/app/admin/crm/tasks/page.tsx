"use client";

import { useCallback, useEffect, useState } from "react";
import { CrmNav, WIDE } from "../crm-ui";
import { AddTask, TaskRow, plusDays, type Task } from "../tasks-panel";

interface Data { today: string; tasks: Task[]; done: Task[]; counts: { overdue: number; today: number; upcoming: number; open: number } }

const GROUPS: { key: Task["bucket"]; title: string }[] = [
  { key: "overdue", title: "Overdue" },
  { key: "today", title: "Due today" },
  { key: "upcoming", title: "Next 7 days" },
  { key: "later", title: "Later" },
];

export default function TasksPage() {
  const [d, setD] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; area: string | null }[]>([]);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [emailing, setEmailing] = useState(false);

  async function emailMe() {
    setEmailing(true); setNotice(null); setError(null);
    const res = await fetch("/api/admin/crm/tasks/digest", { method: "POST" });
    const b = await res.json().catch(() => ({}));
    setEmailing(false);
    if (b.sent) return setNotice("Sent to " + b.email + ": " + b.tasks + " task" + (b.tasks === 1 ? "" : "s") + ".");
    if (b.reason === "nothing_due") return setNotice("Nothing is due today or overdue, so there's nothing to email. (The morning email isn't sent on quiet days either.)");
    if (b.reason === "sending_not_configured") return setError("Sending isn't set up yet: add RESEND_API_KEY and NEWSLETTER_FROM in Vercel.");
    setError("Could not send it" + (b.detail ? ": " + b.detail : "."));
  }

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/crm/tasks");
    if (!res.ok) return setError("Could not load — are you logged in as an admin?");
    setD(await res.json());
  }, []);
  useEffect(() => { load(); }, [load]);

  // Company search for the add form (waits a moment after typing).
  useEffect(() => {
    if (picked || search.trim().length < 2) { setResults([]); return; }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/crm/companies?search=${encodeURIComponent(search.trim())}`);
      if (res.ok) setResults(((await res.json()).rows as { id: string; name: string; area: string | null }[]).slice(0, 6));
    }, 250);
    return () => clearTimeout(t);
  }, [search, picked]);

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
          <h1 style={{ fontSize: "22px", margin: 0 }}>Tasks</h1>
          <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
            <button className="btn ghost" disabled={emailing} onClick={emailMe}>{emailing ? "Sending…" : "Email me this list"}</button>
            {!adding && <button className="btn primary" onClick={() => setAdding(true)}>+ Add task</button>}
          </div>
        </div>
        <p className="text-muted" style={{ fontSize: "13px" }}>
          Follow-ups for venues and colleges: calls to make, walkthroughs to send, visits to do. When someone replies to an email and you mark it
          in the CRM, a &quot;Reply to…&quot; task is added for you automatically. Each weekday morning, if anything is due or overdue,
          the team gets it by email.
        </p>
        {notice && <p className="mono" style={{ color: "var(--green)", fontSize: "12.5px" }}>{notice}</p>}
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {adding && d && (
          <div className="card">
            <div className="field">
              <label>Company</label>
              {picked ? (
                <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                  <strong style={{ fontSize: "14px" }}>{picked.name}</strong>
                  <button className="btn ghost" onClick={() => { setPicked(null); setSearch(""); }}>Change</button>
                </div>
              ) : (
                <>
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Start typing a company name…" />
                  {results.map((r) => (
                    <button key={r.id} type="button" className="btn ghost" style={{ display: "block", width: "100%", textAlign: "left", marginTop: "4px" }} onClick={() => { setPicked({ id: r.id, name: r.name }); setResults([]); }}>
                      {r.name}{r.area ? ` · ${r.area}` : ""}
                    </button>
                  ))}
                </>
              )}
            </div>
            <AddTask companyId={picked?.id} defaultDate={plusDays(d.today, 1)} onAdded={() => { setAdding(false); setPicked(null); setSearch(""); load(); }} />
            <button className="btn ghost" style={{ marginTop: "8px" }} onClick={() => setAdding(false)}>Cancel</button>
          </div>
        )}

        {!d ? (
          !error && <p className="text-muted">Loading…</p>
        ) : (
          <>
            <div className="stat-grid" style={{ marginTop: "12px" }}>
              <div className="stat-tile"><div className="stat-label">Overdue</div><div className="stat-value" style={d.counts.overdue ? { color: "var(--red-deep)" } : undefined}>{d.counts.overdue}</div></div>
              <div className="stat-tile"><div className="stat-label">Due today</div><div className="stat-value">{d.counts.today}</div></div>
              <div className="stat-tile"><div className="stat-label">Next 7 days</div><div className="stat-value">{d.counts.upcoming}</div></div>
              <div className="stat-tile"><div className="stat-label">All open</div><div className="stat-value">{d.counts.open}</div></div>
            </div>
            {d.counts.open === 0 && <p className="text-muted" style={{ marginTop: "16px" }}>Nothing to do. Add a task from here, or from any company or contact page.</p>}
            {GROUPS.map((g) => {
              const items = d.tasks.filter((t) => t.bucket === g.key);
              return items.length === 0 ? null : (
                <div key={g.key}>
                  <div className="section-title" style={g.key === "overdue" ? { color: "var(--red-deep)" } : undefined}>{g.title} ({items.length})</div>
                  <div className="card">{items.map((t) => <TaskRow key={t.id} task={t} today={d.today} onChange={load} />)}</div>
                </div>
              );
            })}
            {d.done.length > 0 && (
              <>
                <button className="dispute-link" style={{ marginTop: "18px" }} onClick={() => setShowDone((v) => !v)}>{showDone ? "Hide" : "Show"} recently completed</button>
                {showDone && <div className="card">{d.done.map((t) => <TaskRow key={t.id} task={t} today={d.today} onChange={load} />)}</div>}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
