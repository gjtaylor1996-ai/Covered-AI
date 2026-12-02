"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";
import { STAGE_LABELS, type CrmStageKey } from "@/lib/crm-constants";

const TABS = [
  { href: "/admin/crm", label: "Overview" },
  { href: "/admin/crm/pipeline", label: "Pipeline" },
  { href: "/admin/crm/companies", label: "Companies" },
  { href: "/admin/crm/contacts", label: "Contacts" },
  { href: "/admin/crm/tasks", label: "Tasks" },
  { href: "/admin/crm/replies", label: "Replies" },
  { href: "/admin/crm/lists", label: "Lists" },
  { href: "/admin/marketing", label: "Marketing →" },
];

/** Header plus the CRM tabs, shared by every CRM page. */
export function CrmNav() {
  const path = usePathname() ?? "";
  const active = (href: string) => (href === "/admin/crm" ? path === href : path.startsWith(href));
  return (
    <>
      <AppHeader links={[{ href: "/admin", label: "Admin" }]} />
      <div className="content" style={{ paddingBottom: 0 }}>
        <div className="section-title" style={{ marginTop: 0 }}>CRM</div>
        <nav style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {TABS.map((t) => (
            <Link key={t.href} href={t.href} className={`btn ${active(t.href) ? "primary" : "ghost"}`} style={{ textDecoration: "none" }}>
              {t.label}
            </Link>
          ))}
        </nav>
      </div>
    </>
  );
}

const STAGE_TONE: Record<string, string> = {
  prospect: "pending", contacted: "pending", in_conversation: "pending", not_a_fit: "rejected",
};
export function StageBadge({ stage }: { stage: string }) {
  return (
    <span className={`badge ${STAGE_TONE[stage] ?? "confirmed"}`} style={{ marginTop: 0 }}>
      {STAGE_LABELS[stage as CrmStageKey] ?? stage}
    </span>
  );
}

export function EmailStatusBadge({ status }: { status: string }) {
  if (status === "ok") return null;
  const label: Record<string, string> = { unsubscribed: "unsubscribed", bounced: "bounced", complained: "reported spam", manual: "do not email" };
  return <span className="badge rejected" style={{ marginTop: 0 }}>{label[status] ?? status}</span>;
}

export const fmtDate = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
export const fmtDay = (d: string | Date | null | undefined) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

export interface TimelineItem {
  id: string; at: string; kind: string; title: string; detail?: string | null; contactEmail?: string | null;
  opened?: boolean; clicked?: boolean; unsubscribed?: boolean;
}

const ICON: Record<string, string> = {
  note: "📝", stage_change: "↗", replied: "↩", do_not_email: "⛔", signup: "★", imported: "⇣", task_done: "✔", email: "✉",
};

/** A contact's or company's history, newest first. */
export function Timeline({ items }: { items: TimelineItem[] }) {
  if (items.length === 0) return <p className="text-muted" style={{ fontSize: "13px" }}>Nothing yet.</p>;
  return (
    <div>
      {items.map((t) => (
        <div key={`${t.kind}-${t.id}`} style={{ display: "flex", gap: "10px", padding: "10px 0", borderTop: "1px solid rgba(31,38,35,0.08)" }}>
          <div style={{ width: "22px", textAlign: "center", flexShrink: 0 }}>{ICON[t.kind] ?? "•"}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: "13.5px", fontWeight: t.kind === "note" ? 400 : 600 }}>
              {t.kind === "note" || t.kind === "stage_change" || t.kind === "do_not_email" || t.kind === "replied" || t.kind === "task_done" ? (
                <>
                  <span className="mono" style={{ fontSize: "11px", textTransform: "uppercase", letterSpacing: "0.04em" }}>{t.title}</span>
                  {t.detail && <div style={{ fontWeight: 400, whiteSpace: "pre-wrap", marginTop: "2px" }}>{t.detail}</div>}
                </>
              ) : (
                <>
                  {t.title}
                  {t.detail && <span className="text-muted" style={{ fontWeight: 400 }}> · {t.detail}</span>}
                </>
              )}
            </div>
            <div className="text-muted" style={{ fontSize: "11.5px", marginTop: "3px" }}>
              {fmtDate(t.at)}
              {t.contactEmail ? ` · ${t.contactEmail}` : ""}
              {t.kind === "email" && (
                <>
                  {" · "}{t.clicked ? "clicked" : t.opened ? "opened" : "not opened yet"}
                  {t.unsubscribed ? " · unsubscribed" : ""}
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Wider page for tables and record pages. */
export const WIDE = { maxWidth: "1100px" } as const;
