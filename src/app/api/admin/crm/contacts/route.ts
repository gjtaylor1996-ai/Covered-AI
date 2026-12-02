import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { normEmail, suppressedSet } from "@/lib/crm";

const PAGE_SIZE = 50;

/** Contacts, searchable by email, name or company, 50 a page. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const sp = new URL(request.url).searchParams;
  const page = Math.max(1, Number.parseInt(sp.get("page") ?? "1", 10) || 1);
  const search = sp.get("search")?.trim();
  const where = search
    ? {
        OR: [
          { email: { contains: search, mode: "insensitive" as const } },
          { firstName: { contains: search, mode: "insensitive" as const } },
          { lastName: { contains: search, mode: "insensitive" as const } },
          { company: { name: { contains: search, mode: "insensitive" as const } } },
        ],
      }
    : {};
  const [total, rows] = await Promise.all([
    db.crmContact.count({ where }),
    db.crmContact.findMany({
      where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE,
      select: { id: true, email: true, firstName: true, lastName: true, repliedAt: true, company: { select: { id: true, name: true } } },
    }),
  ]);
  const suppressed = await suppressedSet(rows.map((r) => r.email));
  return NextResponse.json({
    rows: rows.map((r) => ({ ...r, emailStatus: suppressed.get(r.email) ?? "ok" })),
    total, page, pageSize: PAGE_SIZE,
  });
}

const createSchema = z.object({
  email: z.string().trim().email(),
  companyId: z.string().uuid().optional(),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  phone: z.string().trim().max(40).optional(),
  jobTitle: z.string().trim().max(100).optional(),
});

/** Adds a contact, optionally to a company. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  if (d.companyId && !(await db.crmCompany.findUnique({ where: { id: d.companyId }, select: { id: true } }))) {
    return NextResponse.json({ error: "company_not_found" }, { status: 400 });
  }
  const email = normEmail(d.email);
  const existing = await db.crmContact.findUnique({ where: { email }, select: { id: true } });
  if (existing) return NextResponse.json({ error: "already_exists", contact: { id: existing.id } }, { status: 409 });
  const c = await db.crmContact.create({
    data: {
      email, companyId: d.companyId ?? null, firstName: d.firstName || null, lastName: d.lastName || null,
      phone: d.phone || null, jobTitle: d.jobTitle || null, source: "manual",
    },
  });
  return NextResponse.json({ contact: { id: c.id } }, { status: 201 });
}
