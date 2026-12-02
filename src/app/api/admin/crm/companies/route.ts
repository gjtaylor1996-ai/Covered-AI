import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { filterOptions, filterToWhere, parseFilter } from "@/lib/crm";

const PAGE_SIZE = 50;

/** Companies, filtered and paged (50 a page). */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const sp = new URL(request.url).searchParams;
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const where = filterToWhere(parseFilter(sp));
  const [total, rows] = await Promise.all([
    db.crmCompany.count({ where }),
    db.crmCompany.findMany({
      where,
      orderBy: [{ rank: { sort: "asc", nulls: "last" } }, { name: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, name: true, kind: true, stage: true, legalForm: true, area: true, venueType: true, fitTier: true, venueId: true,
        _count: { select: { contacts: true } },
      },
    }),
  ]);
  return NextResponse.json({
    rows: rows.map(({ _count, ...r }) => ({ ...r, contacts: _count.contacts })),
    total,
    page,
    pageSize: PAGE_SIZE,
    options: await filterOptions(),
  });
}

const createSchema = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(["venue", "education"]).default("venue"),
  area: z.string().trim().max(100).optional(),
  venueType: z.string().trim().max(100).optional(),
  domain: z.string().trim().max(200).optional(),
  email: z.string().trim().email().optional().or(z.literal("")),
});

/** Adds a company by hand, optionally with its first contact. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const company = await db.crmCompany.create({
    data: { name: d.name, kind: d.kind, area: d.area || null, venueType: d.venueType || null, domain: d.domain || null, source: "manual" },
  });
  if (d.email) {
    const email = d.email.toLowerCase();
    await db.crmContact.upsert({ where: { email }, create: { email, companyId: company.id, source: "manual" }, update: { companyId: company.id } });
  }
  await writeAuditLog({ adminId: auth.admin.id, action: "crm.company_create", targetType: "CrmCompany", targetId: company.id, reason: d.name });
  return NextResponse.json({ company: { id: company.id } }, { status: 201 });
}
