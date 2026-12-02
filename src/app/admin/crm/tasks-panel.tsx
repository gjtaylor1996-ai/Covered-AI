"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

export interface Task {
  id: string; title: string; kind: "call" | "email" | "visit" | "other"; notes: string | null; dueDate: string;
  bucket: "overdue" | "today" | "upcoming" | "later" | "done"; doneAt: string | null;
  company: { id: string; name: string } | null; contact: { id: string; name: string } | null;
}

export const KIND_LABEL = { call: "Call", email: "Email", visit: "Visit", other: "Other" } as const;
export const KIND_ICON = { call: "☎", email: "✉", visit: "🚶", other: "•" } as const;

const fmtDue = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Adds a number of days to a YYYY-MM-DD date. */
export function plusDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const BUCKET_TONE: Record<string, string> = { overdue: "rejected", today: "pending", upcoming: "confirmed", later: "confirmed", done: "confirmed" };

/** One task: tick it off, move its date, or delete it. */
export function TaskRow({ task, today, onChange, showWho = true }: { task: Task; today: string; onChange: () => void; showWho?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function patch(body: object) {
    setBusy(true); setErr(null);
    const res = await fetch(`/api/admin/crm/tasks/${task.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (!res.ok) return setErr(res.status === 403 ? "Only an ops manager or super admin can change tasks." : "Could not save.");
    onChange();
  }
  async function del() {
    if (!window.confirm(`Delete the task "${task.title}"?`)) return;
    setBusy(true);
    const res = await fetch(`/api/admin/crm/tasks/${task.id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setErr("Could not delete it.");
    onChange();
  }

  const done = Boolean(task.doneAt);
  return (
    <div style={{ display: "flex", gap: "10px", padding: "10px 0", borderTop: "1px solid rgba(31,38,35,0.08)", opacity: done ? 0.6 : 1 }}>
      <input type="checkbox" checked={done} disabled={busy} onChange={(e) => patch({ done: e.target.checked })} style={{ width: "auto", marginTop: "4px" }} aria-label={`Mark "${task.title}" as done`} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontSize: "13.5px", fontWeight: 600, textDecoration: done ? "line-through" : undefined }}>
          <span title={KIND_LABEL[task.kind]} style={{ marginRight: "6px" }}>{KIND_ICON[task.kind]}</span>{task.title}
        </div>
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "center", marginTop: "4px", fontSize: "12px" }}>
          <span className={`badge ${BUCKET_TONE[task.bucket]}`} style={{ marginTop: 0 }}>
            {done ? "done" : task.bucket === "overdue" ? `overdue · ${fmtDue(task.dueDate)}` : task.bucket === "today" ? "due today" : fmtDue(task.dueDate)}
          </span>
          {showWho && task.company && <Link href={`/admin/crm/companies/${task.company.id}`}>{task.company.name}</Link>}
          {showWho && task.contact && <Link href={`/admin/crm/contacts/${task.contact.id}`} className="text-muted">{task.contact.name}</Link>}
        </div>
        {task.notes && <div className="text-muted" style={{ fontSize: "12px", marginTop: "4px", whiteSpace: "pre-wrap" }}>{task.notes}</div>}
        {!done && (
          <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "6px", alignItems: "center" }}>
            <button className="btn ghost" style={{ padding: "3px 9px" }} disabled={busy} onClick={() => patch({ dueDate: plusDays(today, 1) })}>Tomorrow</button>
            <button className="btn ghost" style={{ padding: "3px 9px" }} disabled={busy} onClick={() => patch({ dueDate: plusDays(today, 7) })}>Next week</button>
            <input type="date" value={task.dueDate} disabled={busy} onChange={(e) => e.target.value && patch({ dueDate: e.target.value })} style={{ width: "auto", padding: "3px 6px", fontSize: "12px" }} aria-label="Due date" />
            <button className="dispute-link" onClick={del}>Delete</button>
          </div>
        )}
        {err && <p className="mono text-error" style={{ fontSize: "11.5px", margin: "4px 0 0" }}>{err}</p>}
      </div>
    </div>
  );
}

/** The add-a-task form, for a given company or contact. */
export function AddTask({ companyId, contactId, defaultDate, onAdded, children }: { companyId?: string; contactId?: string; defaultDate: string; onAdded: () => void; children?: React.ReactNode }) {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("call");
  const [dueDate, setDueDate] = useState(defaultDate);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => setDueDate(defaultDate), [defaultDate]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    const res = await fetch("/api/admin/crm/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, kind, dueDate, companyId, contactId }) });
    setBusy(false);
    if (!res.ok) return setErr(res.status === 403 ? "Only an ops manager or super admin can add tasks." : res.status === 400 ? "Pick a company or contact first, and fill in the task." : "Could not add the task.");
    setTitle("");
    onAdded();
  }

  return (
    <form onSubmit={add} style={{ display: "grid", gap: "8px", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", alignItems: "end" }}>
      {children}
      <div style={{ gridColumn: "span 2", minWidth: 0 }}>
        <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Call to arrange a walkthrough" aria-label="Task" />
      </div>
      <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
        {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{KIND_ICON[k as keyof typeof KIND_ICON]} {v}</option>)}
      </select>
      <input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} aria-label="Due date" />
      <button className="btn primary" disabled={busy || !title.trim()}>{busy ? "Adding…" : "Add task"}</button>
      {err && <p className="mono text-error" style={{ fontSize: "12px", gridColumn: "1 / -1", margin: 0 }}>{err}</p>}
    </form>
  );
}

/** A company's or contact's follow-up tasks, with a form to add one. */
export function TasksPanel({ companyId, contactId }: { companyId?: string; contactId?: string }) {
  const [data, setData] = useState<{ today: string; tasks: Task[]; done: Task[] } | null>(null);
  const [showDone, setShowDone] = useState(false);

  const load = useCallback(async () => {
    const q = companyId ? `companyId=${companyId}` : `contactId=${contactId}`;
    const res = await fetch(`/api/admin/crm/tasks?${q}`);
    if (res.ok) setData(await res.json());
  }, [companyId, contactId]);
  useEffect(() => { load(); }, [load]);

  if (!data) return null;
  const tomorrow = plusDays(data.today, 1);
  return (
    <div className="card">
      {data.tasks.length === 0 && <p className="text-muted" style={{ fontSize: "13px", margin: "0 0 10px" }}>No open tasks.</p>}
      {data.tasks.map((t) => <TaskRow key={t.id} task={t} today={data.today} onChange={load} showWho={false} />)}
      <div style={{ marginTop: "12px", paddingTop: "12px", borderTop: data.tasks.length ? "1px solid rgba(31,38,35,0.08)" : undefined }}>
        <AddTask companyId={companyId} contactId={contactId} defaultDate={tomorrow} onAdded={load} />
      </div>
      {data.done.length > 0 && (
        <>
          <button className="dispute-link" style={{ marginTop: "12px" }} onClick={() => setShowDone((v) => !v)}>{showDone ? "Hide" : "Show"} {data.done.length} completed</button>
          {showDone && data.done.map((t) => <TaskRow key={t.id} task={t} today={data.today} onChange={load} showWho={false} />)}
        </>
      )}
    </div>
  );
}
