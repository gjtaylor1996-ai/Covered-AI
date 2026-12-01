"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { CONTACT_EMAIL } from "@/lib/contact";

interface RefDetails {
  refereeName: string;
  workerFirstName: string;
  businessName: string;
  workerRoleThere: string;
  period: string;
}

export default function GiveReferencePage() {
  const [token, setToken] = useState<string | null>(null);
  const [details, setDetails] = useState<RefDetails | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "invalid" | "sending" | "done" | "error">("loading");
  const [workedTogether, setWorkedTogether] = useState<boolean | null>(null);
  const [reliability, setReliability] = useState<"yes" | "mostly" | "no" | null>(null);
  const [jobTitle, setJobTitle] = useState("");
  const [note, setNote] = useState("");
  const [consent, setConsent] = useState(false);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(t);
    if (!t) {
      setState("invalid");
      return;
    }
    fetch(`/api/references/respond?token=${encodeURIComponent(t)}`)
      .then(async (res) => {
        if (!res.ok) return setState("invalid");
        setDetails((await res.json()).reference);
        setState("ready");
      })
      .catch(() => setState("error"));
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const res = await fetch("/api/references/respond", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        workedTogether,
        reliability: workedTogether ? reliability : undefined,
        refereeJobTitle: jobTitle,
        note,
        consent,
      }),
    });
    if (res.ok) setState("done");
    else if (res.status === 404) setState("invalid");
    else setState("error");
  }

  const name = details?.workerFirstName ?? "this person";
  const canSubmit = consent && workedTogether !== null && (workedTogether === false || reliability !== null);

  return (
    <div className="auth-split">
      <div className="auth-brand-panel">
        <div className="auth-brand-top">
          <BrandMark />
          <span>Covered</span>
        </div>
        <div className="auth-brand-mid">
          <h1 className="auth-headline">One question. Under a minute.</h1>
          <p className="auth-headline-sub">
            Covered helps London venues find hospitality staff who turn up. A quick word from someone who&apos;s
            managed them helps people who are new to us get their first shifts.
          </p>
        </div>
        <div className="auth-brand-foot">Covered · Hospitality staffing · Questions? {CONTACT_EMAIL}</div>
      </div>

      <div className="auth-form-panel">
        <div className="auth-form-card">
          {state === "loading" && <p className="text-muted">Loading…</p>}

          {state === "invalid" && (
            <>
              <h2 className="auth-form-title">This link has already been used or has expired</h2>
              <p className="auth-form-sub">Reference links work once and last 14 days. No action is needed from you.</p>
            </>
          )}

          {state === "done" && (
            <>
              <h2 className="auth-form-title">Thank you</h2>
              <p className="auth-form-sub">
                Your answer has been sent to the Covered team to check. {name} won&apos;t see what you said.
              </p>
            </>
          )}

          {details && (state === "ready" || state === "sending" || state === "error") && (
            <form onSubmit={handleSubmit}>
              <h2 className="auth-form-title">Reference for {details.workerFirstName}</h2>
              <p className="auth-form-sub">
                Hi {details.refereeName}. {details.workerFirstName} says they worked for you at{" "}
                <strong>{details.businessName}</strong> as {details.workerRoleThere} ({details.period}).
              </p>

              <div className="field">
                <label>Did {name} work for you there?</label>
                <div className="radio-row">
                  <label>
                    <input type="radio" name="worked" checked={workedTogether === true} onChange={() => setWorkedTogether(true)} />
                    Yes
                  </label>
                  <label>
                    <input type="radio" name="worked" checked={workedTogether === false} onChange={() => setWorkedTogether(false)} />
                    No, or I don&apos;t know them
                  </label>
                </div>
              </div>

              {workedTogether && (
                <div className="field">
                  <label>Did {name} turn up reliably for their shifts?</label>
                  <div className="radio-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: "6px" }}>
                    <label>
                      <input type="radio" name="rel" checked={reliability === "yes"} onChange={() => setReliability("yes")} />
                      Yes, always or almost always
                    </label>
                    <label>
                      <input type="radio" name="rel" checked={reliability === "mostly"} onChange={() => setReliability("mostly")} />
                      Mostly, with a few problems
                    </label>
                    <label>
                      <input type="radio" name="rel" checked={reliability === "no"} onChange={() => setReliability("no")} />
                      No
                    </label>
                  </div>
                </div>
              )}

              <div className="field">
                <label>Your job title (optional)</label>
                <input value={jobTitle} maxLength={80} placeholder="e.g. General manager" onChange={(e) => setJobTitle(e.target.value)} />
              </div>
              <div className="field">
                <label>Anything to add? (optional)</label>
                <textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
              </div>

              <label
                style={{
                  display: "flex",
                  gap: "8px",
                  alignItems: "flex-start",
                  margin: "4px 0 14px",
                  fontFamily: "'IBM Plex Sans', sans-serif",
                  fontSize: "12.5px",
                  letterSpacing: "normal",
                  textTransform: "none",
                  color: "var(--ink)",
                  lineHeight: 1.45,
                }}
              >
                <input type="checkbox" style={{ width: "auto", marginTop: "3px" }} checked={consent} onChange={(e) => setConsent(e.target.checked)} />
                <span>
                  I&apos;m happy for Covered to store this answer and contact me to confirm it. {name} won&apos;t see my
                  answer, and venues only see whether a reference was given, never my name, business or answer.
                </span>
              </label>

              {state === "error" && (
                <div className="error-box">
                  <span className="error-icon">⚠</span>
                  <span>Something went wrong. Please try again.</span>
                </div>
              )}
              <button type="submit" className="btn primary" disabled={!canSubmit || state === "sending"} style={{ width: "100%" }}>
                {state === "sending" ? "Sending…" : "Send reference"}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
