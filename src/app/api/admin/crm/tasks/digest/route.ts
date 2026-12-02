import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { sendTaskDigest } from "@/lib/task-digest";

/**
 * "Email me this list": sends today's task email to the admin who asked,
 * straight away. Handy for seeing what the morning email looks like.
 */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const me = await db.adminUser.findUnique({ where: { id: auth.admin.id }, select: { user: { select: { email: true } } } });
  if (!me) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const result = await sendTaskDigest({ to: [me.user.email] });
  return NextResponse.json({ ...result, email: me.user.email }, { status: result.sent || result.reason === "nothing_due" ? 200 : 503 });
}
