"use client";

import { useEffect, useState } from "react";
import { WORKER_ROLE_LABELS, type WorkerRoleKey } from "@/lib/types";
import { AppHeader } from "@/components/AppHeader";

type VerificationField = "rightToWorkStatus" | "idVerificationStatus" | "dbsStatus";

interface QueueWorker {
  id: string;
  name: string;
  primaryRole: WorkerRoleKey;
  rightToWorkStatus: string;
  rightToWorkMethod: string | null;
  rightToWorkShareCode: string | null;
  rightToWorkDob: string | null;
  ageGroup: "adult" | "young" | "too_young" | "unknown";
  ageAllowed: boolean;
  rightToWorkNationality: string | null;
  rightToWorkPassportNumber: string | null;
  rightToWorkSubmittedAt: string | null;
  idVerificationStatus: string;
  personaInquiryId: string | null;
  idVerificationSubmittedAt: string | null;
  dbsStatus: string;
  dbsApplicationRef: string | null;
  dbsSubmittedAt: string | null;
}

const FIELD_LABELS: Record<VerificationField, string> = {
  rightToWorkStatus: "Right to work",
  idVerificationStatus: "ID verification",
  dbsStatus: "DBS check",
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

export default function AdminVerificationPage() {
  const [workers, setWorkers] = useState<QueueWorker[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});

  async function load() {
    const res = await fetch("/api/admin/verification-queue");
    if (!res.ok) {
      setError("Could not load the queue — are you logged in as an admin?");
      return;
    }
    const body = await res.json();
    setWorkers(body.workers);
  }

  useEffect(() => {
    load();
  }, []);

  async function decide(workerId: string, field: VerificationField, status: "verified" | "rejected") {
    const key = `${workerId}:${field}`;
    const reason = reasons[key];
    if (!reason?.trim()) {
      setError("Enter a reason before deciding.");
      return;
    }
    setBusyKey(key);
    setError(null);
    const res = await fetch(`/api/admin/verification/${workerId}/override`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ field, status, reason }),
    });
    setBusyKey(null);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(
        body.error === "under_age"
          ? "This worker's date of birth shows they're too young, so they can't be approved."
          : body.error === "date_of_birth_required"
            ? "There's no date of birth on record yet, so right to work can't be approved."
            : "Could not record that decision."
      );
      return;
    }
    setReasons((r) => {
      const next = { ...r };
      delete next[key];
      return next;
    });
    await load();
  }

  return (
    <div className="page">
      <AppHeader
        links={[
          { href: "/admin", label: "Admin" },
          { href: "/admin/disputes", label: "Disputes" },
          { href: "/admin/dashboard", label: "Dashboard" },
          { href: "/admin/signups", label: "Signups" },
        ]}
      />
      <div className="content">
        <h1 style={{ fontSize: "22px", marginBottom: "8px" }}>Verification queue</h1>
        <p className="text-muted why-box" style={{ marginTop: 0 }}>
          ID verification resolves automatically via Persona except when it comes back
          anything other than &quot;approved&quot; — right to work and DBS always land here,
          since neither has a self-serve API to check automatically.
        </p>

        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {workers === null ? (
          <p className="text-muted">Loading…</p>
        ) : workers.length === 0 ? (
          <p className="text-muted">Nothing pending.</p>
        ) : (
          workers.map((w) => (
            <div key={w.id} className="card">
              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                <div className="avatar">{initials(w.name)}</div>
                <div>
                  <div style={{ fontWeight: 600, fontSize: "14.5px" }}>{w.name}</div>
                  <div className="text-muted" style={{ fontSize: "12px" }}>
                    {WORKER_ROLE_LABELS[w.primaryRole]}
                  </div>
                </div>
              </div>

              {(w.ageGroup === "young" || w.ageGroup === "too_young") && (
                <p className="mono text-error" style={{ fontSize: "12.5px", margin: "8px 0 0" }}>
                  {!w.ageAllowed
                    ? "Too young on the date of birth given: do not approve."
                    : "Aged 16 or 17. Check the date of birth against the document itself before approving."}
                </p>
              )}

              {w.idVerificationStatus === "pending" && (
                <div className="verification-item">
                  <div className="verification-item-header">
                    <span style={{ fontWeight: 600, fontSize: "13px" }}>{FIELD_LABELS.idVerificationStatus}</span>
                    <span className="badge pending" style={{ marginTop: 0 }}>pending</span>
                  </div>
                  {w.personaInquiryId && (
                    <p className="text-muted" style={{ fontSize: "12.5px", margin: "6px 0" }}>
                      Persona inquiry {w.personaInquiryId}
                    </p>
                  )}
                  <input
                    value={reasons[`${w.id}:idVerificationStatus`] ?? ""}
                    onChange={(e) =>
                      setReasons((r) => ({ ...r, [`${w.id}:idVerificationStatus`]: e.target.value }))
                    }
                    placeholder="Reason (required)"
                    style={{ marginTop: "6px" }}
                  />
                  <DecisionButtons
                    busy={busyKey === `${w.id}:idVerificationStatus`}
                    onDecide={(status) => decide(w.id, "idVerificationStatus", status)}
                  />
                </div>
              )}

              {w.rightToWorkStatus === "pending" && (
                <div className="verification-item">
                  <div className="verification-item-header">
                    <span style={{ fontWeight: 600, fontSize: "13px" }}>{FIELD_LABELS.rightToWorkStatus}</span>
                    <span className="badge pending" style={{ marginTop: 0 }}>pending</span>
                  </div>
                  {w.rightToWorkMethod === "share_code" && w.rightToWorkShareCode && (
                    <p style={{ fontSize: "12.5px", margin: "6px 0" }}>
                      Share code <strong>{w.rightToWorkShareCode}</strong>, DOB{" "}
                      {w.rightToWorkDob && new Date(w.rightToWorkDob).toLocaleDateString("en-GB")}.
                      Check at{" "}
                      <a
                        href="https://www.gov.uk/view-right-to-work"
                        target="_blank"
                        rel="noreferrer"
                      >
                        gov.uk/view-right-to-work
                      </a>
                      .
                    </p>
                  )}
                  {w.rightToWorkMethod === "manual_document" && (
                    <p style={{ fontSize: "12.5px", margin: "6px 0" }}>
                      <strong>Manual passport check needed</strong>: {w.rightToWorkNationality} citizen,
                      passport <strong>{w.rightToWorkPassportNumber}</strong>, DOB{" "}
                      {w.rightToWorkDob && new Date(w.rightToWorkDob).toLocaleDateString("en-GB")}.
                      British/Irish citizens aren&apos;t issued a share code — arrange to physically
                      inspect this worker&apos;s original passport in person before confirming. A photo
                      or scan is not sufficient evidence for this check.
                    </p>
                  )}
                  <input
                    value={reasons[`${w.id}:rightToWorkStatus`] ?? ""}
                    onChange={(e) =>
                      setReasons((r) => ({ ...r, [`${w.id}:rightToWorkStatus`]: e.target.value }))
                    }
                    placeholder="Reason (required)"
                    style={{ marginTop: "6px" }}
                  />
                  <DecisionButtons
                    busy={busyKey === `${w.id}:rightToWorkStatus`}
                    onDecide={(status) => decide(w.id, "rightToWorkStatus", status)}
                  />
                </div>
              )}

              {w.dbsStatus === "pending" && (
                <div className="verification-item">
                  <div className="verification-item-header">
                    <span style={{ fontWeight: 600, fontSize: "13px" }}>{FIELD_LABELS.dbsStatus}</span>
                    <span className="badge pending" style={{ marginTop: 0 }}>pending</span>
                  </div>
                  {w.dbsApplicationRef && (
                    <p className="text-muted" style={{ fontSize: "12.5px", margin: "6px 0" }}>
                      Application ref {w.dbsApplicationRef}
                    </p>
                  )}
                  <input
                    value={reasons[`${w.id}:dbsStatus`] ?? ""}
                    onChange={(e) => setReasons((r) => ({ ...r, [`${w.id}:dbsStatus`]: e.target.value }))}
                    placeholder="Reason (required)"
                    style={{ marginTop: "6px" }}
                  />
                  <DecisionButtons
                    busy={busyKey === `${w.id}:dbsStatus`}
                    onDecide={(status) => decide(w.id, "dbsStatus", status)}
                  />
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function DecisionButtons({
  busy,
  onDecide,
}: {
  busy: boolean;
  onDecide: (status: "verified" | "rejected") => void;
}) {
  return (
    <div style={{ marginTop: "8px", display: "flex", gap: "8px" }}>
      <button className="btn primary" disabled={busy} onClick={() => onDecide("verified")}>
        Verify
      </button>
      <button className="btn ghost" disabled={busy} onClick={() => onDecide("rejected")}>
        Reject
      </button>
    </div>
  );
}
