import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth";
import { getAdminUser } from "@/lib/permissions";

/**
 * Newsletter routes are admin only. Any admin can look; only an ops manager
 * or super admin can create, import, test or send (it emails real people).
 */
export async function requireNewsletterAdmin(request: NextRequest, write: boolean) {
  const session = await getSessionFromRequest(request);
  if (!session || session.role !== "admin") {
    return { error: NextResponse.json({ error: "not_authenticated" }, { status: 401 }) };
  }
  const admin = await getAdminUser(session.userId);
  if (!admin) return { error: NextResponse.json({ error: "forbidden" }, { status: 403 }) };
  if (write && admin.role === "reviewer") {
    return { error: NextResponse.json({ error: "needs_ops_manager" }, { status: 403 }) };
  }
  return { admin };
}
