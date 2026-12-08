"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { WORKER_ROLE_LABELS, type WorkerRoleKey } from "@/lib/types";
import { formatTime12h } from "@/components/TimeInput";
import { AppHeader } from "@/components/AppHeader";
import { formatMiles } from "@/lib/geo";
import { YOUNG_VENUE_CHECKLIST } from "@/lib/young-worker-rules";

interface PaymentInfo {
  status: string;
  workerAmountCents: number;
  commissionAmountCents: number;
  totalAmountCents: number;
  failureReason: string | null;
  venueChargeFailed: boolean;
  venueChargeFailureReason: string | null;
  stripePaymentIntentId: string | null;
}

const PAYMENT_BADGE: Record<string, string> = {
  pending_setup: "pending",
  charging: "pending",
  charged: "pending",
  paid_out: "confirmed",
  failed: "rejected",
};

const PAYMENT_LABEL: Record<string, string> = {
  pending_setup: "payout pending",
  charging: "processing",
  charged: "processing",
  paid_out: "paid out",
  failed: "payout failed",
};

interface ShiftDetail {
  id: string;
  role: WorkerRoleKey;
  date: string;
  startTime: string;
  endTime: string;
  hourlyRate: number;
  status: string;
  respondBy: string | null;
  worker: { id: string; name: string; under18?: boolean } | null;
  payment: PaymentInfo | null;
  venueFeedback: {
    id: string;
    paidOnTime: boolean;
    breaksGiven: boolean;
    matchedDescription: boolean;
    comment: string | null;
    dispute: { status: string; checkType: string | null; evidence: string | null } | null;
  } | null;
}

interface Candidate {
  id: string;
  name: string;
  primaryRole: WorkerRoleKey;
  yearsExperience: number;
  hourlyRate: number;
  reliabilityScore: number | null;
  reliabilityTier: string;
  shiftsCompleted: number;
  isFavourite: boolean;
  matchScore: number;
  isNewWorker: boolean;
  hasCv: boolean;
  isReferenced: boolean;
  distanceMi: number | null;
  under18: boolean;
}

// Search filters, spec §4. An empty value means "no filter".
const FILTERS: { key: string; label: string; options: [string, string][] }[] = [
  {
    key: "maxDistance",
    label: "Distance",
    options: [["", "Any"], ["2", "Within 2 mi"], ["5", "Within 5 mi"], ["10", "Within 10 mi"], ["15", "Within 15 mi"], ["20", "Within 20 mi"]],
  },
  {
    key: "minExperience",
    label: "Experience",
    options: [["", "Any"], ["1", "1+ years"], ["2", "2+ years"], ["5", "5+ years"]],
  },
  {
    key: "minReliability",
    label: "Reliability",
    options: [["", "Any"], ["80", "80+"], ["85", "85+"], ["93", "93+"]],
  },
  {
    key: "sort",
    label: "Sort by",
    options: [["", "Best match"], ["distance", "Nearest"], ["reliability", "Reliability"], ["experience", "Experience"]],
  },
];

// Quick actions from the prototype (covered.html, applyQuickAction) —
// preset search filters, not a separate feature.
const QUICK_ACTIONS: { key: string; label: string; params: Record<string, string> }[] = [
  { key: "tonight", label: "⚡ Need someone tonight", params: { minReliability: "85", sort: "match" } },
  { key: "weekend", label: "🗓 Weekend cover", params: { availability: "weekend", sort: "match" } },
  { key: "kitchen", label: "🍳 Kitchen roles", params: { role: "__kitchen__", sort: "match" } },
];

const TIER_LABEL: Record<string, string> = {
  rising: "Rising",
  reliable: "Reliable",
  top_rated: "Top rated",
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

export default function VenueShiftDetailPage() {
  const params = useParams<{ id: string }>();
  const [shift, setShift] = useState<ShiftDetail | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [confirmedAttendance, setConfirmedAttendance] = useState(true);
  const [onTime, setOnTime] = useState(true);
  const [minutesLate, setMinutesLate] = useState("0");
  const [disputing, setDisputing] = useState(false);
  const [disputeReason, setDisputeReason] = useState("");
  const [disputeNote, setDisputeNote] = useState("");
  const [quickAction, setQuickAction] = useState<string | null>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [venueLocated, setVenueLocated] = useState(true);
  const [venuePostcode, setVenuePostcode] = useState("");
  const [postcodeError, setPostcodeError] = useState<string | null>(null);
  const [searchVersion, setSearchVersion] = useState(0);
  // The under-18 candidate whose checklist is open, and whether it's ticked.
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [youngConfirmed, setYoungConfirmed] = useState(false);

  async function loadShift() {
    const res = await fetch(`/api/shifts/${params.id}`);
    if (!res.ok) {
      setError("Could not load this shift.");
      return;
    }
    const body = await res.json();
    setShift(body.shift);
  }

  useEffect(() => {
    loadShift();
  }, [params.id]);

  useEffect(() => {
    if (shift?.status !== "open") return;
    const action = QUICK_ACTIONS.find((a) => a.key === quickAction);
    const params = new URLSearchParams({ role: shift.role, shiftId: shift.id, ...action?.params });
    // A quick action's own role filter (e.g. kitchen roles) overrides
    // this shift's specific role — matches the prototype, where quick
    // actions replace the role filter rather than combine with it.
    if (action?.params.role) params.set("role", action.params.role);
    // A filter the venue has picked wins over the quick action's preset.
    for (const [key, value] of Object.entries(filters)) {
      if (value) params.set(key, value);
    }
    let stale = false;
    fetch(`/api/candidates?${params}`)
      .then((res) => res.json())
      .then((body) => {
        if (stale) return;
        setCandidates(body.candidates);
        setVenueLocated(body.venueLocated);
      })
      .catch(() => setError("Could not load candidates."));
    return () => {
      stale = true;
    };
  }, [shift?.id, shift?.status, shift?.role, quickAction, filters, searchVersion]);

  async function saveVenuePostcode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setPostcodeError(null);
    const res = await fetch("/api/venues/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postcode: venuePostcode }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setPostcodeError(
        body.error === "unknown_postcode" ? "We couldn't find that postcode. Check it and try again." : "Could not save the postcode."
      );
      return;
    }
    setSearchVersion((v) => v + 1);
  }

  async function toggleFavourite(workerId: string) {
    await fetch(`/api/venues/me/favourites/${workerId}`, { method: "POST" });
    setCandidates((cs) =>
      cs ? cs.map((c) => (c.id === workerId ? { ...c, isFavourite: !c.isFavourite } : c)) : cs
    );
  }

  async function handleOffer(workerId: string, under18Confirmed = false) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/shifts/${params.id}/offer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(under18Confirmed ? { workerId, under18Confirmed } : { workerId }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(
        body.error === "worker_double_booked"
          ? "That worker already has an overlapping shift."
          : body.error === "exceeds_new_worker_cap"
            ? `This shift pays more than the £${(body.maxShiftValueCents / 100).toFixed(2)} cap for a worker with no track record yet.`
            : body.error === "outside_worker_travel_range"
              ? "Your venue is further than that worker is willing to travel."
              : body.error === "under18_confirmation_required"
                ? "Confirm the under-18 checks before offering this shift."
                : (body.message ?? "Could not send the offer.")
      );
      return;
    }
    await loadShift();
  }

  async function handleCancel() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/shifts/${params.id}/cancel`, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setError("Could not cancel this shift.");
      return;
    }
    await loadShift();
  }

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/shifts/${params.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        confirmedAttendance,
        onTime,
        minutesLate: onTime ? 0 : Number.parseInt(minutesLate, 10) || 0,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      setError("Could not mark this shift complete.");
      return;
    }
    await loadShift();
  }

  async function handleRetryCharge() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/shifts/${params.id}/charge`, { method: "POST" });
    setBusy(false);
    if (!res.ok) {
      setError("Could not retry payment.");
      return;
    }
    await loadShift();
  }

  async function submitDispute() {
    if (!shift?.venueFeedback || !disputeReason.trim() || !disputeNote.trim()) {
      setError("Fill in both the reason and a note before submitting.");
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/disputes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        targetType: "venue_feedback",
        targetId: shift.venueFeedback.id,
        reason: disputeReason,
        note: disputeNote,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setError(
        body.error === "already_disputed"
          ? "This has already been disputed."
          : "Could not submit the dispute."
      );
      return;
    }
    setDisputing(false);
    setDisputeReason("");
    setDisputeNote("");
    await loadShift();
  }

  if (error && !shift) {
    return (
      <div className="page">
        <AppHeader
          links={[
            { href: "/venue/shifts", label: "All shifts" },
            { href: "/venue/disputes", label: "Disputes" },
            { href: "/venue/billing", label: "Billing" },
          ]}
        />
        <div className="content">
          <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>
        </div>
      </div>
    );
  }
  if (!shift) {
    return (
      <div className="page">
        <AppHeader
          links={[
            { href: "/venue/shifts", label: "All shifts" },
            { href: "/venue/disputes", label: "Disputes" },
            { href: "/venue/billing", label: "Billing" },
          ]}
        />
        <div className="content">
          <p className="text-muted">Loading…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <AppHeader
        links={[
          { href: "/venue/shifts", label: "All shifts" },
          { href: "/venue/disputes", label: "Disputes" },
          { href: "/venue/billing", label: "Billing" },
        ]}
      />
      <div className="content">
        <h1 style={{ fontSize: "22px", marginBottom: "6px" }}>{WORKER_ROLE_LABELS[shift.role]}</h1>
        <p className="text-muted" style={{ fontSize: "13px", margin: "0 0 10px" }}>
          {new Date(shift.date).toLocaleDateString("en-GB")}, {formatTime12h(shift.startTime)}–
          {formatTime12h(shift.endTime)} · £{shift.hourlyRate}/hr
        </p>
        <span className={`badge ${shift.status === "confirmed" || shift.status === "completed" ? "confirmed" : shift.status === "offered" ? "pending" : "rejected"}`}>
          {shift.status.replace(/_/g, " ")}
        </span>
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}

        {shift.status === "open" && (
          <section style={{ marginTop: "20px" }}>
            <div className="section-title" style={{ marginTop: 0 }}>Offer to a candidate</div>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginBottom: "14px" }}>
              {QUICK_ACTIONS.map((a) => (
                <button
                  key={a.key}
                  className={`chip ${quickAction === a.key ? "active" : ""}`}
                  onClick={() => setQuickAction(quickAction === a.key ? null : a.key)}
                >
                  {a.label}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", marginBottom: "6px" }}>
              {FILTERS.map((f) => (
                <div key={f.key} className="field" style={{ flex: "1 1 130px", minWidth: 0 }}>
                  <label htmlFor={`filter-${f.key}`}>{f.label}</label>
                  <select
                    id={`filter-${f.key}`}
                    value={filters[f.key] ?? ""}
                    disabled={!venueLocated && f.key === "maxDistance"}
                    onChange={(e) => setFilters((current) => ({ ...current, [f.key]: e.target.value }))}
                  >
                    {f.options.map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {venueLocated ? (
              <p className="text-muted" style={{ fontSize: "12px", margin: "0 0 14px" }}>
                Distances are straight-line from your postcode. Workers who won&apos;t travel this far aren&apos;t shown.
              </p>
            ) : (
              <form onSubmit={saveVenuePostcode} className="card">
                <div className="field">
                  <label htmlFor="venue-postcode">Add your venue&apos;s postcode to filter by distance</label>
                  <input
                    id="venue-postcode"
                    required
                    value={venuePostcode}
                    onChange={(e) => setVenuePostcode(e.target.value)}
                    placeholder="e.g. SE1 9GY"
                  />
                </div>
                {postcodeError && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{postcodeError}</p>}
                <button type="submit" className="btn primary" disabled={busy}>Save postcode</button>
              </form>
            )}
            {candidates === null ? (
              <p className="text-muted">Loading candidates…</p>
            ) : candidates.length === 0 ? (
              <p className="text-muted">
                No candidates found.{Object.values(filters).some(Boolean) || quickAction ? " Try widening your filters." : ""}
              </p>
            ) : (
              candidates.map((c) => (
                <div key={c.id} className="card candidate-card">
                  <div className="candidate-top">
                    <div className="candidate-identity">
                      <div className="avatar">{initials(c.name)}</div>
                      <div style={{ minWidth: 0 }}>
                        <div className="candidate-name">
                          {c.name}
                          <button
                            onClick={() => toggleFavourite(c.id)}
                            title="Favourite"
                            className="fav-btn"
                          >
                            {c.isFavourite ? "★" : "☆"}
                          </button>
                        </div>
                        <div className="text-muted" style={{ fontSize: "12px" }}>
                          {WORKER_ROLE_LABELS[c.primaryRole]} · {c.yearsExperience}y exp ·{" "}
                          {c.shiftsCompleted} shift{c.shiftsCompleted === 1 ? "" : "s"} completed
                          {venueLocated && ` · ${c.distanceMi === null ? "Distance unknown" : formatMiles(c.distanceMi)}`}
                        </div>
                      </div>
                    </div>
                    <button
                      className="btn primary"
                      disabled={busy}
                      onClick={() => {
                        if (!c.under18) return handleOffer(c.id);
                        setConfirmingId(confirmingId === c.id ? null : c.id);
                        setYoungConfirmed(false);
                      }}
                    >
                      Offer
                    </button>
                  </div>
                  <div className="candidate-badges">
                    {c.under18 ? (
                      <span className="badge pending" style={{ marginTop: 0 }}>
                        Aged 16–17 · no score
                      </span>
                    ) : (
                      <span className={`tier-badge ${c.reliabilityTier}`}>
                        {c.reliabilityScore !== null ? `${c.reliabilityScore} · ` : ""}
                        {TIER_LABEL[c.reliabilityTier] ?? c.reliabilityTier}
                      </span>
                    )}
                    <span className="match-score">Match {c.matchScore}</span>
                    {c.isNewWorker && (
                      <span className="badge pending" style={{ marginTop: 0 }}>
                        New — capped shift value
                      </span>
                    )}
                    {c.isReferenced && (
                      <span
                        className="badge confirmed"
                        style={{ marginTop: 0 }}
                        title="A past manager confirmed this worker turned up reliably. Checked by Covered. Not part of the reliability score."
                      >
                        ✓ Referenced
                      </span>
                    )}
                    {c.hasCv && (
                      <a href={`/api/workers/${c.id}/cv`} target="_blank" rel="noreferrer" className="cv-link">
                        View CV
                      </a>
                    )}
                  </div>
                  {c.under18 && confirmingId === c.id && (
                    <div className="why-box" style={{ marginTop: "12px", fontSize: "12.5px" }}>
                      <strong>{c.name} is 16 or 17.</strong> Before you offer this shift, confirm that:
                      <ul style={{ margin: "8px 0", paddingLeft: "18px" }}>
                        {YOUNG_VENUE_CHECKLIST.map((item) => (
                          <li key={item}>{item}</li>
                        ))}
                      </ul>
                      <label style={{ display: "flex", gap: "8px", alignItems: "flex-start", marginBottom: "10px", textTransform: "none", fontFamily: "inherit", fontSize: "12.5px", letterSpacing: "normal", color: "inherit" }}>
                        <input
                          type="checkbox"
                          checked={youngConfirmed}
                          onChange={(e) => setYoungConfirmed(e.target.checked)}
                          style={{ width: "auto", marginTop: "2px" }}
                        />
                        <span>I confirm all of the above for this shift.</span>
                      </label>
                      <button className="btn primary" disabled={busy || !youngConfirmed} onClick={() => handleOffer(c.id, true)}>
                        Confirm and send offer
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </section>
        )}

        {shift.worker?.under18 && (
          <p className="why-box" style={{ marginTop: "16px", fontSize: "12.5px" }}>
            <strong>{shift.worker.name} is 16 or 17.</strong> They need adult supervision, a 30 minute break on shifts
            over 4 and a half hours, and must not work behind a bar.
          </p>
        )}

        {shift.status === "offered" && (
          <p style={{ marginTop: "16px", fontSize: "13.5px" }}>
            Offered to <strong>{shift.worker?.name}</strong>, awaiting response
            {shift.respondBy &&
              ` by ${new Date(shift.respondBy).toLocaleTimeString("en-GB")}`}
            .
          </p>
        )}

        {shift.status === "confirmed" && (
          <section style={{ marginTop: "16px" }}>
            <p style={{ fontSize: "13.5px" }}>
              Confirmed with <strong>{shift.worker?.name}</strong>.{" "}
              <button className="btn ghost" disabled={busy} onClick={handleCancel}>
                Cancel shift
              </button>
            </p>
            <div className="section-title">Mark complete</div>
            <form onSubmit={handleComplete} className="card">
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontFamily: "'IBM Plex Sans', sans-serif", fontSize: "13.5px", textTransform: "none", letterSpacing: "normal", color: "var(--ink)" }}>
                <input
                  type="checkbox"
                  style={{ width: "auto" }}
                  checked={confirmedAttendance}
                  onChange={(e) => setConfirmedAttendance(e.target.checked)}
                />
                Showed up and completed the shift
              </label>
              {confirmedAttendance && (
                <>
                  <label style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "10px", fontFamily: "'IBM Plex Sans', sans-serif", fontSize: "13.5px", textTransform: "none", letterSpacing: "normal", color: "var(--ink)" }}>
                    <input
                      type="checkbox"
                      style={{ width: "auto" }}
                      checked={onTime}
                      onChange={(e) => setOnTime(e.target.checked)}
                    />
                    On time
                  </label>
                  {!onTime && (
                    <div className="field" style={{ maxWidth: "160px", marginTop: "10px" }}>
                      <label>Minutes late</label>
                      <input
                        type="number"
                        min="0"
                        value={minutesLate}
                        onChange={(e) => setMinutesLate(e.target.value)}
                      />
                    </div>
                  )}
                </>
              )}
              <button type="submit" className="btn primary" disabled={busy} style={{ marginTop: "12px" }}>
                Submit
              </button>
            </form>
          </section>
        )}

        {["completed", "no_show", "cancelled_by_worker", "cancelled_by_venue"].includes(
          shift.status
        ) && <p className="text-muted" style={{ marginTop: "16px" }}>This shift is closed ({shift.status.replace(/_/g, " ")}).</p>}

        {shift.status === "completed" && shift.payment && (
          <section style={{ marginTop: "16px" }}>
            <div className="section-title" style={{ marginTop: 0 }}>Payment</div>
            <div className="card">
              <p style={{ fontSize: "13.5px", marginBottom: "10px" }}>
                Worker payout:{" "}
                <span className={`badge ${PAYMENT_BADGE[shift.payment.status] ?? "pending"}`}>
                  {PAYMENT_LABEL[shift.payment.status] ?? shift.payment.status.replace(/_/g, " ")}
                </span>
              </p>
              <div className="stat-grid" style={{ marginBottom: shift.payment.failureReason ? "10px" : 0 }}>
                <div className="stat-tile">
                  <div className="stat-label">Total</div>
                  <div className="stat-value">£{(shift.payment.totalAmountCents / 100).toFixed(2)}</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-label">To worker</div>
                  <div className="stat-value">£{(shift.payment.workerAmountCents / 100).toFixed(2)}</div>
                </div>
                <div className="stat-tile">
                  <div className="stat-label">Commission</div>
                  <div className="stat-value">£{(shift.payment.commissionAmountCents / 100).toFixed(2)}</div>
                </div>
              </div>
              {shift.payment.failureReason && (
                <p className="text-error" style={{ fontSize: "12.5px" }}>{shift.payment.failureReason}</p>
              )}
              <p style={{ fontSize: "13.5px", marginTop: "10px" }}>
                Your card charge:{" "}
                <span
                  className={`badge ${shift.payment.venueChargeFailed ? "rejected" : shift.payment.stripePaymentIntentId ? "confirmed" : "pending"}`}
                >
                  {shift.payment.venueChargeFailed ? "failed" : shift.payment.stripePaymentIntentId ? "succeeded" : "not charged yet"}
                </span>
              </p>
              {shift.payment.venueChargeFailed && (
                <p className="text-error" style={{ fontSize: "12.5px" }}>
                  {shift.payment.venueChargeFailureReason}
                  {shift.payment.status === "paid_out" &&
                    " The worker has already been paid for this shift regardless — this only affects your card."}
                </p>
              )}
              {(shift.payment.status === "pending_setup" ||
                shift.payment.status === "failed" ||
                shift.payment.venueChargeFailed) && (
                <button className="btn primary" disabled={busy} onClick={handleRetryCharge}>
                  Retry payment
                </button>
              )}
            </div>
          </section>
        )}

        {shift.status === "completed" && shift.venueFeedback && (
          <section style={{ marginTop: "16px" }}>
            <div className="section-title" style={{ marginTop: 0 }}>Worker&apos;s rating of you</div>
            <div className="card">
              <div className="comment-flags" style={{ marginBottom: shift.venueFeedback.comment ? "5px" : 0 }}>
                <span className={`comment-flag ${shift.venueFeedback.paidOnTime ? "yes" : "no"}`}>
                  {shift.venueFeedback.paidOnTime ? "Paid on time" : "Not paid on time"}
                </span>
                <span className={`comment-flag ${shift.venueFeedback.breaksGiven ? "yes" : "no"}`}>
                  {shift.venueFeedback.breaksGiven ? "Breaks given" : "Breaks missed"}
                </span>
                <span className={`comment-flag ${shift.venueFeedback.matchedDescription ? "yes" : "no"}`}>
                  {shift.venueFeedback.matchedDescription ? "As described" : "Didn't match"}
                </span>
              </div>
              {shift.venueFeedback.comment && (
                <p className="comment-text" style={{ marginBottom: "10px" }}>{shift.venueFeedback.comment}</p>
              )}

              {shift.venueFeedback.dispute ? (
                shift.venueFeedback.dispute.status === "pending_review" ? (
                  <div>
                    <span className={`check-badge ${shift.venueFeedback.dispute.checkType ?? "subjective"}`}>
                      {shift.venueFeedback.dispute.checkType === "objective" ? "Fast-track" : "Standard review"}
                    </span>
                    {shift.venueFeedback.dispute.evidence && (
                      <div className="check-evidence">{shift.venueFeedback.dispute.evidence}</div>
                    )}
                    <div className="check-turnaround">
                      A person still makes the final call on whether it counts against your trust score.
                    </div>
                  </div>
                ) : shift.venueFeedback.dispute.status === "resolved_excluded" ? (
                  <span className="resolved-tag excluded">Resolved — excluded from your trust score</span>
                ) : (
                  <span className="resolved-tag stands">Resolved — record stands, included in your trust score</span>
                )
              ) : disputing ? (
                <div>
                  <div className="field">
                    <input
                      placeholder="Reason (e.g. this doesn't match what happened)"
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <textarea
                      placeholder="Note — give the details a reviewer would need"
                      value={disputeNote}
                      onChange={(e) => setDisputeNote(e.target.value)}
                    />
                  </div>
                  <div style={{ display: "flex", gap: "8px" }}>
                    <button className="btn primary" disabled={busy} onClick={submitDispute}>Submit dispute</button>
                    <button className="btn ghost" onClick={() => setDisputing(false)}>Cancel</button>
                  </div>
                </div>
              ) : (
                <button className="dispute-link" onClick={() => setDisputing(true)}>Dispute this record</button>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
