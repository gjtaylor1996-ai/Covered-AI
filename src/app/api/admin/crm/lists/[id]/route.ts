import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { filterToWhere, type CompanyFilter } from "@/lib/crm";

/** A list's current members (first 100 companies). */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const l = await db.crmList.findUnique({ where: { id: params.id } });
  if (!l) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const where = filterToWhere(l.filter as CompanyFilter);
  const [total, companies] = await Promise.all([
    db.crmCompany.count({ where }),
    db.crmCompany.findMany({
      where, orderBy: [{ rank: { sort: "asc", nulls: "last" } }, { name: "asc" }], take: 100,
      select: { id: true, name: true, stage: true, area: true, legalForm: true, _count: { select: { contacts: true } } },
    }),
  ]);
  return NextResponse.json({
    list: { id: l.id, name: l.name, filter: l.filter },
    total,
    companies: companies.map(({ _count, ...c }) => ({ ...c, contacts: _count.contacts })),
  });
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const l = await db.crmList.delete({ where: { id: params.id } }).catch(() => null);
  if (!l) return NextResponse.json({ error: "not_found" }, { status: 404 });
  await writeAuditLog({ adminId: auth.admin.id, action: "crm.list_delete", targetType: "CrmList", targetId: l.id, reason: l.name });
  return NextResponse.json({ ok: true });
}
