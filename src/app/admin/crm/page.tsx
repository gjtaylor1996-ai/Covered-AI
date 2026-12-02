"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CrmNav, WIDE, fmtDate } from "./crm-ui";
import { STAGES, STAGE_LABELS, type CrmStageKey } from "@/lib/crm-constants";

interface Overview {
  tasks: { overdue: number; today: number };
  byStage: { kind: "venue" | "education"; stage: CrmStageKey; count: number }[];
  counts: { venues: number; colleges: number; contacts: number; companiesWithoutEmail: number; legalFormUnchecked: number };
  activity: {
    id: string; type: string; body: string | null; createdAt: string;
    company: { id: string; name: string } | null;
    contact: { id: string; email: string; company: { id: string; name: string } | null } | null;
  }[];
}

const TITLES: Record<string, string> = { note: "Note", stage_change: "Stage changed", replied: "Replied", do_not_email: "Do not email", signup: "Signed up", imported: "Imported", task_done: "Task done" };

export default function CrmOverviewPage() {
  const [d, setD] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const res = await fetch("/api/admin/crm/overview");
      if (!res.ok) return setError("Could not load — are you logged in as an admin?");
      setD(await res.json());
    })();
  }, []);

  const count = (kind: string, stage: string) => d?.byStage.find((b) => b.kind === kind && b.stage === stage)?.count ?? 0;
  const stagesFor = (kind: "venue" | "education") =>
    STAGES.filter((s) => d?.byStage.some((b) => b.kind === kind && b.stage === s));

  return (
    <div className="page" style={WIDE}>
      <CrmNav />
      <div className="content">
        {error && <p className="mono text-error" style={{ fontSize: "12.5px" }}>{error}</p>}
        {!d ? (
          !error && <p className="text-muted">Loading…</p>
        ) : (
          <>
            <Link href="/admin/crm/tasks" className="card" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", textDecoration: "none", color: "inherit", marginBottom: "12px" }}>
              <span style={{ fontSize: "14px" }}>
                <strong>{d.tasks.overdue + d.tasks.today === 0 ? "No tasks due" : `${d.tasks.today} due today`}</strong>
                {d.tasks.overdue > 0 && <span className="text-error"> · {d.tasks.overdue} overdue</span>}
              </span>
              <span className="mono" style={{ fontSize: "12px" }}>Open tasks →</span>
            </Link>
            <div className="stat-grid">
              <div className="stat-tile"><div className="stat-label">Venues</div><div className="stat-value">{d.counts.venues}</div></div>
              <div className="stat-tile"><div className="stat-label">Colleges</div><div className="stat-value">{d.counts.colleges}</div></div>
              <div className="stat-tile"><div className="stat-label">Contacts</div><div className="stat-value">{d.counts.contacts}</div></div>
              <div className="stat-tile"><div className="stat-label">No email yet</div><div className="stat-value">{d.counts.companiesWithoutEmail}</div></div>
            </div>
            {d.counts.legalFormUnchecked > 0 && (
              <p className="text-muted why-box" style={{ marginTop: "12px" }}>
                <strong>{d.counts.legalFormUnchecked}</strong> companies haven&apos;t been checked as limited companies or sole traders. UK email rules
                only allow cold marketing email to limited companies, and sole traders are never added to a newsletter from here. Set it on a
                company page, or select several in Companies and set it in bulk.
              </p>
            )}

            {(["venue", "education"] as const).map((kind) =>
              stagesFor(kind).length === 0 ? null : (
                <div key={kind}>
                  <div className="section-title">{kind === "venue" ? "Venues by stage" : "Colleges by stage"}</div>
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    {stagesFor(kind).map((s) => (
                      <Link key={s} href={`/admin/crm/companies?kind=${kind}&stage=${s}`} className="stat-tile" style={{ textDecoration: "none", color: "inherit", minWidth: "130px", flex: "0 1 auto" }}>
                        <div className="stat-label">{STAGE_LABELS[s]}</div>
                        <div className="stat-value">{count(kind, s)}</div>
                      </Link>
                    ))}
                  </div>
                </div>
              )
            )}

            <div className="section-title">Recent activity</div>
            {d.activity.length === 0 ? (
              <p className="text-muted" style={{ fontSize: "13px" }}>Nothing yet. Activity appears here as you add notes and venues sign up.</p>
            ) : (
              <div className="card">
                {d.activity.map((a, i) => {
                  const company = a.company ?? a.contact?.company;
                  return (
                    <div key={a.id} style={{ padding: "8px 0", borderTop: i ? "1px solid rgba(31,38,35,0.08)" : undefined, fontSize: "13px" }}>
                      <strong>{TITLES[a.type] ?? a.type}</strong>
                      {company && <> · <Link href={`/admin/crm/companies/${company.id}`}>{company.name}</Link></>}
                      {a.contact && !company && <> · <Link href={`/admin/crm/contacts/${a.contact.id}`}>{a.contact.email}</Link></>}
                      {a.body && <div className="text-muted" style={{ whiteSpace: "pre-wrap" }}>{a.body.length > 160 ? `${a.body.slice(0, 160)}…` : a.body}</div>}
                      <div className="text-muted" style={{ fontSize: "11.5px" }}>{fmtDate(a.createdAt)}</div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
