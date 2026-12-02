import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { OUTREACH_STAGES, STAGES, STAGE_LABELS, buildTimeline, suppressedSet } from "@/lib/crm";

/** A company: its details, contacts (with email status) and timeline. */
export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const c = await db.crmCompany.findUnique({
    where: { id: params.id },
    include: { contacts: { orderBy: { createdAt: "asc" } } },
  });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const emails = c.contacts.map((x) => x.email);
  const suppressed = await suppressedSet(emails);
  return NextResponse.json({
    company: c,
    contacts: c.contacts.map((x) => ({
      id: x.id, email: x.email, firstName: x.firstName, lastName: x.lastName, phone: x.phone, jobTitle: x.jobTitle,
      repliedAt: x.repliedAt, emailStatus: suppressed.get(x.email) ?? "ok",
    })),
    timeline: await buildTimeline({ companyId: c.id }, emails),
  });
}

const optional = (max: number) => z.string().trim().max(max).nullable().optional();
const patchSchema = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  stage: z.enum(STAGES as [string, ...string[]]).optional(),
  legalForm: z.enum(["unknown", "limited", "sole_trader"]).optional(),
  domain: optional(200), city: optional(100), area: optional(100), venueType: optional(100), venueCategory: optional(100),
  cuisine: optional(100), firstLine: optional(600), fitTier: optional(40), description: optional(2000),
  eduType: optional(200), eduProvision: optional(2000), eduConfirmed: optional(200), eduRoute: optional(2000),
});

/** Edits a company. A stage change is logged on its timeline. */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const before = await db.crmCompany.findUnique({ where: { id: params.id }, select: { stage: true, venueId: true } });
  if (!before) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (parsed.data.stage && parsed.data.stage !== before.stage) {
    // A venue on Covered takes its stage from what it does in the app; everyone else moves between outreach stages.
    if (before.venueId) return NextResponse.json({ error: "follows_app" }, { status: 409 });
    if (!(OUTREACH_STAGES as string[]).includes(parsed.data.stage)) return NextResponse.json({ error: "app_stage" }, { status: 400 });
  }
  const data = Object.fromEntries(Object.entries(parsed.data).map(([k, v]) => [k, typeof v === "string" && v === "" ? null : v]));
  await db.crmCompany.update({ where: { id: params.id }, data: data as never });
  if (parsed.data.stage && parsed.data.stage !== before.stage) {
    await db.crmActivity.create({
      data: {
        companyId: params.id, type: "stage_change", createdById: auth.admin.id,
        body: `Stage: ${STAGE_LABELS[before.stage]} to ${STAGE_LABELS[parsed.data.stage as keyof typeof STAGE_LABELS]}`,
      },
    });
  }
  return NextResponse.json({ ok: true });
}

/** Deletes a company and its notes. Signed-up venues can't be deleted here. */
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const c = await db.crmCompany.findUnique({ where: { id: params.id }, select: { name: true, venueId: true } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (c.venueId) return NextResponse.json({ error: "is_signed_up_venue" }, { status: 409 });
  await db.crmCompany.delete({ where: { id: params.id } });
  await writeAuditLog({ adminId: auth.admin.id, action: "crm.company_delete", targetType: "CrmCompany", targetId: params.id, reason: c.name });
  return NextResponse.json({ ok: true });
}

const noteSchema = z.object({ note: z.string().trim().min(1).max(4000) });

/** Adds a note to the company's timeline. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = noteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  if (!(await db.crmCompany.findUnique({ where: { id: params.id }, select: { id: true } }))) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  await db.crmActivity.create({ data: { companyId: params.id, type: "note", body: parsed.data.note, createdById: auth.admin.id } });
  return NextResponse.json({ ok: true });
}
