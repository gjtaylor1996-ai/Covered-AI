import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { bucketOf, dueFromString, dueToString, isDateString, londonToday } from "@/lib/crm-tasks";

const SELECT = {
  id: true, title: true, kind: true, dueAt: true, notes: true, doneAt: true, createdAt: true,
  company: { select: { id: true, name: true } },
  contact: { select: { id: true, email: true, firstName: true, lastName: true, company: { select: { id: true, name: true } } } },
} as const;

/**
 * Tasks. With companyId or contactId: that record's tasks (open first, then
 * recent done). Otherwise: every open task, plus the 20 most recently done.
 */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const sp = new URL(request.url).searchParams;
  const companyId = sp.get("companyId");
  const contactId = sp.get("contactId");
  const scope = companyId
    ? { OR: [{ companyId }, { contact: { companyId } }] }
    : contactId ? { contactId } : {};
  const today = londonToday();
  const [open, done] = await Promise.all([
    db.crmTask.findMany({ where: { doneAt: null, ...scope }, orderBy: [{ dueAt: "asc" }, { createdAt: "asc" }], take: 500, select: SELECT }),
    db.crmTask.findMany({ where: { doneAt: { not: null }, ...scope }, orderBy: { doneAt: "desc" }, take: 20, select: SELECT }),
  ]);
  const shape = (t: (typeof open)[number]) => ({
    id: t.id, title: t.title, kind: t.kind, notes: t.notes, dueDate: dueToString(t.dueAt), bucket: bucketOf(t.dueAt, t.doneAt, today),
    doneAt: t.doneAt, company: t.company ?? t.contact?.company ?? null,
    contact: t.contact ? { id: t.contact.id, name: [t.contact.firstName, t.contact.lastName].filter(Boolean).join(" ") || t.contact.email } : null,
  });
  const openTasks = open.map(shape);
  return NextResponse.json({
    today,
    tasks: openTasks,
    done: done.map(shape),
    counts: {
      overdue: openTasks.filter((t) => t.bucket === "overdue").length,
      today: openTasks.filter((t) => t.bucket === "today").length,
      upcoming: openTasks.filter((t) => t.bucket === "upcoming").length,
      open: openTasks.length,
    },
  });
}

const createSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    kind: z.enum(["call", "email", "visit", "other"]).default("other"),
    dueDate: z.string().refine(isDateString, "invalid_date"),
    notes: z.string().trim().max(2000).optional(),
    companyId: z.string().uuid().optional(),
    contactId: z.string().uuid().optional(),
  })
  .refine((d) => d.companyId || d.contactId, { message: "needs_record" });

/** Adds a follow-up task to a company or a contact. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const needsRecord = parsed.error.issues.some((i) => i.message === "needs_record");
    return NextResponse.json({ error: needsRecord ? "needs_record" : "invalid_request" }, { status: 400 });
  }
  const d = parsed.data;
  let companyId = d.companyId ?? null;
  if (d.contactId) {
    const c = await db.crmContact.findUnique({ where: { id: d.contactId }, select: { companyId: true } });
    if (!c) return NextResponse.json({ error: "contact_not_found" }, { status: 404 });
    companyId = companyId ?? c.companyId;
  }
  if (companyId && !(await db.crmCompany.findUnique({ where: { id: companyId }, select: { id: true } }))) {
    return NextResponse.json({ error: "company_not_found" }, { status: 404 });
  }
  const t = await db.crmTask.create({
    data: {
      title: d.title, kind: d.kind, dueAt: dueFromString(d.dueDate), notes: d.notes || null,
      companyId, contactId: d.contactId ?? null, createdById: auth.admin.id,
    },
  });
  return NextResponse.json({ task: { id: t.id } }, { status: 201 });
}
