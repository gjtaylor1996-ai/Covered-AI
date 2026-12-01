"use client";

import { useEffect, useState } from "react";
import { WORKER_ROLE_LABELS, type WorkerRoleKey } from "@/lib/types";
import { AppHeader } from "@/components/AppHeader";

interface QueueRef {
  id: string;
  refereeName: string;
  refereeEmail: string | null;
  refereePhone: string | null;
  businessName: string;
  workerRoleThere: string;
  period: string;
  deliveredBy: "email" | "link";
  workedTogether: boolean | null;
  reliability: "yes" | "mostly" | "no" | null;
  refereeJobTitle: string | null;
  refereeNote: string | null;
  respondedAt: string;
  worker: { id: string; name: string; primaryRole: WorkerRoleKey; user: { email: string } };
}

const ANSWER: Record<string, string> = {
  yes: "Yes, always or almost always",
  mostly: "Mostly, with a few problems",
  no: "No",
};

export default function AdminReferencesPage() {
  const [refs, setRefs] = useState<QueueRef[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  async function load() {
    const res = await fetch("/api/admin/references");
    if (!res.ok) {
      setError("Could not load references — are you logged in as an admin?");
      return;
    }
    setRefs((await res.json()).references);
  }

  useEffect(() => {
    load();
  }, []);

  async function decide(id: string, decision: "approved" | "not_approved") {
    const reason = reasons[id];
    if (!reason?.trim()) {
      setError("Enter a reason (for example how you checked it) before deciding.");
      return;
    }
    setBusyId(id);
    setError(null);
    const res = await fetch(`/api/admin/references/${id}/decide`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, reason }),
    });
    setBusyId(null);
    if (!res.ok) {
      setError("Could not record that decision.");
      return;
    }
    await load();
  }

  return (
    <div className="page">
      <AppHeader
        links={[
          { href: "/admin", label: "Admin" },
          { href: "/admin/verification", label: "Verification" },
          { href: "/admin/disputes", label: "Disputes" },
        ]}
      />
      <div className="content">
        <h1 style={{ fontSize: "22px", marginBottom: "8px" }}>References</h1>
        <p className="text-muted why-box" style={{ marginTop: 0 }}>
          Approving adds a &quot;Referenced&quot; badge that venues see. It never changes the reliability score.
          Only a referee who confirmed working with the worker and answered &quot;yes&quot; can be approved. Check the
          referee is real first: a work email at the venue&apos;s own domain, or a call to the venue. Always phone when
          the worker passed the link on themselves.
        </p>

        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {refs === null ? (
          <p className="text-muted">Loading…</p>
        ) : refs.length === 0 ? (
          <p className="text-muted">Nothing waiting.</p>
        ) : (
          refs.map((r) => {
            const approvable = r.workedTogether === true && r.reliability === "yes";
            return (
              <div key={r.id} className="card">
                <div style={{ fontWeight: 600, fontSize: "14.5px" }}>
                  {r.worker.name}{" "}
                  <span className="text-muted" style={{ fontWeight: 400, fontSize: "12px" }}>
                    {WORKER_ROLE_LABELS[r.worker.primaryRole]} · {r.worker.user.email}
                  </span>
                </div>
                <p style={{ fontSize: "12.5px", margin: "8px 0" }}>
                  Referee <strong>{r.refereeName}</strong>
                  {r.refereeJobTitle && `, ${r.refereeJobTitle}`} at <strong>{r.businessName}</strong>
                  <br />
                  {r.refereeEmail ?? "no email"} · {r.refereePhone ?? "no phone"}
                  <br />
                  Worker&apos;s role there: {r.workerRoleThere} ({r.period})
                </p>
                {r.deliveredBy === "link" ? (
                  <span className="badge pending" style={{ marginTop: 0 }}>Link passed on by the worker: phone to confirm</span>
                ) : (
                  <span className="badge confirmed" style={{ marginTop: 0 }}>Emailed to the referee by Covered</span>
                )}
                <div className="verification-item">
                  <p style={{ fontSize: "12.5px", margin: "0 0 4px" }}>
                    Worked together: <strong>{r.workedTogether ? "Yes" : "No, or doesn't know them"}</strong>
                  </p>
                  {r.reliability && (
                    <p style={{ fontSize: "12.5px", margin: "0 0 4px" }}>
                      Turned up reliably: <strong>{ANSWER[r.reliability]}</strong>
                    </p>
                  )}
                  {r.refereeNote && (
                    <p className="text-muted" style={{ fontSize: "12.5px", margin: "0 0 4px" }}>&ldquo;{r.refereeNote}&rdquo;</p>
                  )}
                  <input
                    value={reasons[r.id] ?? ""}
                    onChange={(e) => setReasons((x) => ({ ...x, [r.id]: e.target.value }))}
                    placeholder="Reason, e.g. called the venue and spoke to the referee (required)"
                    style={{ marginTop: "6px" }}
                  />
                  <div style={{ marginTop: "8px", display: "flex", gap: "8px" }}>
                    <button
                      className="btn primary"
                      disabled={busyId === r.id || !approvable}
                      title={approvable ? undefined : "Only a confirmed 'yes' can be approved"}
                      onClick={() => decide(r.id, "approved")}
                    >
                      Approve
                    </button>
                    <button className="btn ghost" disabled={busyId === r.id} onClick={() => decide(r.id, "not_approved")}>
                      Don&apos;t add
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
