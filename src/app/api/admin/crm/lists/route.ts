import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { STAGES, filterToWhere, type CompanyFilter } from "@/lib/crm";

/** Saved lists, each with how many companies and email contacts it holds right now. */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const lists = await db.crmList.findMany({ orderBy: { createdAt: "desc" } });
  const rows = await Promise.all(
    lists.map(async (l) => {
      const where = filterToWhere(l.filter as CompanyFilter);
      const [companies, contacts] = await Promise.all([
        db.crmCompany.count({ where }),
        db.crmContact.count({ where: { company: where } }),
      ]);
      return { id: l.id, name: l.name, filter: l.filter, createdAt: l.createdAt, companies, contacts };
    })
  );
  return NextResponse.json({ lists: rows });
}

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  filter: z.object({
    search: z.string().max(200).optional(),
    kind: z.enum(["venue", "education"]).optional(),
    stages: z.array(z.enum(STAGES as [string, ...string[]])).max(10).optional(),
    area: z.string().max(100).optional(),
    venueType: z.string().max(100).optional(),
    fitTier: z.string().max(40).optional(),
    legalForm: z.enum(["unknown", "limited", "sole_trader"]).optional(),
    hasEmail: z.boolean().optional(),
  }),
});

/** Saves a set of filters as a named list (it updates itself as companies change). */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const l = await db.crmList.create({ data: { name: parsed.data.name, filter: parsed.data.filter, createdById: auth.admin.id } });
  await writeAuditLog({ adminId: auth.admin.id, action: "crm.list_create", targetType: "CrmList", targetId: l.id, reason: l.name });
  return NextResponse.json({ list: { id: l.id } }, { status: 201 });
}
