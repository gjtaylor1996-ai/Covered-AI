import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { dueFromString, isDateString } from "@/lib/crm-tasks";

const patchSchema = z.object({
  done: z.boolean().optional(),
  title: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(["call", "email", "visit", "other"]).optional(),
  dueDate: z.string().refine(isDateString, "invalid_date").optional(),
  notes: z.string().trim().max(2000).nullable().optional(),
});

/** Ticks a task off (or reopens it), changes its date, or edits it. Completing one is logged on the timeline. */
export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const d = parsed.data;
  const t = await db.crmTask.findUnique({ where: { id: params.id } });
  if (!t) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await db.crmTask.update({
    where: { id: t.id },
    data: {
      ...(d.title !== undefined ? { title: d.title } : {}),
      ...(d.kind !== undefined ? { kind: d.kind } : {}),
      ...(d.dueDate !== undefined ? { dueAt: dueFromString(d.dueDate) } : {}),
      ...(d.notes !== undefined ? { notes: d.notes || null } : {}),
      ...(d.done === true && !t.doneAt ? { doneAt: new Date(), doneById: auth.admin.id } : {}),
      ...(d.done === false ? { doneAt: null, doneById: null } : {}),
    },
  });
  if (d.done === true && !t.doneAt && (t.companyId || t.contactId)) {
    await db.crmActivity.create({ data: { companyId: t.companyId, contactId: t.contactId, type: "task_done", body: t.title, createdById: auth.admin.id } });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const t = await db.crmTask.delete({ where: { id: params.id } }).catch(() => null);
  if (!t) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
