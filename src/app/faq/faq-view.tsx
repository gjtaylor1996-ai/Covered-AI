"use client";

import { useState } from "react";
import Link from "next/link";
import { FAQ_CONTACT_EMAIL, type Faq, type FaqAudience } from "@/lib/faqs";

const TABS: { key: FaqAudience; label: string }[] = [
  { key: "worker", label: "For workers" },
  { key: "venue", label: "For venues" },
];

export function FaqView({ initial, faqs: all }: { initial: FaqAudience; faqs: Record<FaqAudience, Faq[]> }) {
  const [audience, setAudience] = useState<FaqAudience>(initial);
  const faqs = all[audience];

  return (
    <div className="page" style={{ padding: "40px 20px 60px" }}>
      <Link href="/" style={{ fontSize: "13px", textDecoration: "none" }}>
        ← Back to Covered
      </Link>
      <h1 style={{ fontSize: "34px", margin: "18px 0 8px" }}>Questions, answered</h1>
      <p style={{ margin: "0 0 22px", lineHeight: 1.55, color: "var(--ink-soft)" }}>
        Covered is a London hospitality staffing app. It&apos;s an early pilot, so we&apos;ve kept these answers to what
        it does today.
      </p>

      <div className="role-pill-row" style={{ marginBottom: "18px" }} role="tablist" aria-label="Choose your audience">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={audience === t.key}
            className={`role-pill ${audience === t.key ? "active" : ""}`}
            onClick={() => setAudience(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div>
        {faqs.map((f) => (
          <details
            key={f.q}
            style={{ background: "var(--card)", border: "1px solid var(--line)", borderRadius: "10px", padding: "14px 16px", marginBottom: "10px" }}
          >
            <summary style={{ cursor: "pointer", fontWeight: 600, lineHeight: 1.4 }}>{f.q}</summary>
            <p style={{ margin: "10px 0 0", lineHeight: 1.6, color: "var(--ink-soft)", fontSize: "14.5px" }}>{f.a}</p>
          </details>
        ))}
      </div>

      <div className="card" style={{ marginTop: "26px", textAlign: "center" }}>
        <p style={{ margin: "0 0 12px", lineHeight: 1.5 }}>
          Still got a question? Email{" "}
          <a href={`mailto:${FAQ_CONTACT_EMAIL}`}>{FAQ_CONTACT_EMAIL}</a>.
        </p>
        <Link
          href={audience === "venue" ? "/signup?role=venue" : "/signup"}
          className="btn primary"
          style={{ display: "inline-block" }}
        >
          {audience === "venue" ? "Set up a venue account" : "Sign up free"}
        </Link>
      </div>
    </div>
  );
}
