"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppHeader } from "@/components/AppHeader";

const TABS = [
  { href: "/admin/marketing", label: "Overview" },
  { href: "/admin/marketing/templates", label: "Emails" },
  { href: "/admin/marketing/automations", label: "Automations" },
  { href: "/admin/marketing/sequences", label: "Sequences" },
  { href: "/admin/newsletters", label: "Newsletters" },
  { href: "/admin/crm", label: "CRM →" },
];

/** Header plus the Marketing tabs, shared by every marketing admin page. */
export function MarketingNav() {
  const path = usePathname() ?? "";
  const active = (href: string) => (href === "/admin/marketing" ? path === href : path.startsWith(href));
  return (
    <>
      <AppHeader links={[{ href: "/admin", label: "Admin" }]} />
      <div className="content" style={{ paddingBottom: 0 }}>
        <div className="section-title" style={{ marginTop: 0 }}>Marketing</div>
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
