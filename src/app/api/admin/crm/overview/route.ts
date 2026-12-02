import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";

/** CRM overview: companies by stage, headline counts and recent activity. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const [byStage, venues, colleges, contacts, noEmail, unchecked, activity] = await Promise.all([
    db.crmCompany.groupBy({ by: ["kind", "stage"], _count: true }),
    db.crmCompany.count({ where: { kind: "venue" } }),
    db.crmCompany.count({ where: { kind: "education" } }),
    db.crmContact.count(),
    db.crmCompany.count({ where: { contacts: { none: {} } } }),
    db.crmCompany.count({ where: { legalForm: "unknown" } }),
    db.crmActivity.findMany({
      orderBy: { createdAt: "desc" }, take: 12,
      select: { id: true, type: true, body: true, createdAt: true, company: { select: { id: true, name: true } }, contact: { select: { id: true, email: true, company: { select: { id: true, name: true } } } } },
    }),
  ]);
  return NextResponse.json({
    byStage: byStage.map((b) => ({ kind: b.kind, stage: b.stage, count: b._count })),
    counts: { venues, colleges, contacts, companiesWithoutEmail: noEmail, legalFormUnchecked: unchecked },
    activity,
  });
}
