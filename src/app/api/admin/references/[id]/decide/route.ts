import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { getAdminUser, writeAuditLog } from "@/lib/permissions";

const schema = z.object({
  decision: z.enum(["approved", "not_approved"]),
  reason: z.string().trim().min(1).max(500),
});

/**
 * The human decision on a reference, logged with admin id and reason
 * (spec §8.2). Only a referee who confirmed working with the worker AND
 * answered "yes" can be approved: the badge means exactly that.
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const admin = await getAdminUser(session.userId);
  if (!admin) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  const { decision, reason } = parsed.data;

  const ref = await db.workerReference.findUnique({ where: { id: params.id } });
  if (!ref || ref.status !== "awaiting_review") {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }
  if (decision === "approved" && !(ref.workedTogether && ref.reliability === "yes")) {
    return NextResponse.json({ error: "not_approvable" }, { status: 400 });
  }

  const result = await db.workerReference.updateMany({
    where: { id: ref.id, status: "awaiting_review" },
    data: { status: decision, reviewedById: admin.id, reviewedAt: new Date(), reviewReason: reason },
  });
  if (result.count === 0) return NextResponse.json({ error: "not_found" }, { status: 404 });

  await writeAuditLog({
    adminId: admin.id,
    action: "reference.decide",
    targetType: "WorkerReference",
    targetId: ref.id,
    reason,
    metadata: { decision, workerId: ref.workerId, deliveredBy: ref.deliveredBy },
  });

  return NextResponse.json({ ok: true });
}
