import { NextRequest, NextResponse } from "next/server";
import { sendTaskDigest } from "@/lib/task-digest";

export const dynamic = "force-dynamic";

/**
 * The morning task email, triggered by Vercel Cron (see vercel.json,
 * weekdays at 07:00 UTC, so 7 or 8 in the morning UK time). Vercel sends
 * `Authorization: Bearer $CRON_SECRET`; without that secret the route refuses
 * to run. Sends nothing on a day with no tasks due.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "cron_not_configured" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await sendTaskDigest();
  return NextResponse.json(result, { status: result.sent || result.reason === "nothing_due" || result.reason === "no_recipients" ? 200 : 503 });
}
