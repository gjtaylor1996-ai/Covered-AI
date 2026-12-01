import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { getWorkerProfile } from "@/lib/permissions";

/**
 * A worker withdraws one of their own references. Works at any stage: a
 * withdrawn approved reference stops counting towards the badge straight
 * away. The link stops working too.
 */
export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "worker") {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  const worker = await getWorkerProfile(session.userId);
  if (!worker) return NextResponse.json({ error: "no_worker_profile" }, { status: 403 });

  const result = await db.workerReference.updateMany({
    where: { id: params.id, workerId: worker.id, status: { not: "withdrawn" } },
    data: { status: "withdrawn" },
  });
  if (result.count === 0) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
