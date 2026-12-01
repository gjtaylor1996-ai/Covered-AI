import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { getAdminUser } from "@/lib/permissions";

/** References a referee has answered, waiting for a person's decision. */
export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "admin") {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  if (!(await getAdminUser(session.userId))) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }

  const references = await db.workerReference.findMany({
    where: { status: "awaiting_review" },
    orderBy: { respondedAt: "asc" },
    select: {
      id: true,
      refereeName: true,
      refereeEmail: true,
      refereePhone: true,
      businessName: true,
      workerRoleThere: true,
      period: true,
      deliveredBy: true,
      workedTogether: true,
      reliability: true,
      refereeJobTitle: true,
      refereeNote: true,
      respondedAt: true,
      createdAt: true,
      worker: { select: { id: true, name: true, primaryRole: true, user: { select: { email: true } } } },
    },
  });
  return NextResponse.json({ references });
}
