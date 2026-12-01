"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { CONTACT_EMAIL } from "@/lib/contact";

/**
 * The page behind every newsletter's unsubscribe link. Unsubscribing takes a
 * button press (not just opening the link), so mail scanners that open every
 * link can't unsubscribe someone by accident.
 */
export default function UnsubscribePage() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "working" | "done" | "invalid" | "error">("idle");

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("t") ?? "");
  }, []);

  async function unsubscribe() {
    if (!token) return;
    setState("working");
    const res = await fetch(`/api/nl/unsubscribe/${encodeURIComponent(token)}`, { method: "POST" });
    setState(res.ok ? "done" : res.status === 404 ? "invalid" : "error");
  }

  const isTest = token === "test";

  return (
    <div className="auth-split">
      <div className="auth-brand-panel">
        <div className="auth-brand-top">
          <BrandMark />
          <span>Covered</span>
        </div>
        <div className="auth-brand-mid">
          <h1 className="auth-headline">Email preferences</h1>
          <p className="auth-headline-sub">Covered is a hospitality staffing platform in London.</p>
        </div>
        <div className="auth-brand-foot">Covered · Questions? {CONTACT_EMAIL}</div>
      </div>
      <div className="auth-form-panel">
        <div className="auth-form-card">
          {token === null ? null : state === "done" ? (
            <>
              <h2 className="auth-form-title">You&apos;re unsubscribed</h2>
              <p className="auth-form-sub">You won&apos;t get any more Covered newsletters. Sorry to see you go.</p>
            </>
          ) : isTest ? (
            <>
              <h2 className="auth-form-title">This is a test email</h2>
              <p className="auth-form-sub">In the real newsletter, this link lets each recipient unsubscribe.</p>
            </>
          ) : !token || state === "invalid" ? (
            <>
              <h2 className="auth-form-title">Link not recognised</h2>
              <p className="auth-form-sub">
                To stop our emails, reply to any of them with &quot;unsubscribe&quot; or email{" "}
                <a href={`mailto:${CONTACT_EMAIL}?subject=unsubscribe`}>{CONTACT_EMAIL}</a>.
              </p>
            </>
          ) : (
            <>
              <h2 className="auth-form-title">Unsubscribe from Covered emails?</h2>
              <p className="auth-form-sub">You won&apos;t get any more Covered newsletters at this address.</p>
              {state === "error" && (
                <div className="error-box">
                  <span className="error-icon">⚠</span>
                  <span>Something went wrong. Please try again, or email {CONTACT_EMAIL}.</span>
                </div>
              )}
              <button className="btn primary" style={{ width: "100%" }} disabled={state === "working"} onClick={unsubscribe}>
                {state === "working" ? "Unsubscribing…" : "Unsubscribe"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
