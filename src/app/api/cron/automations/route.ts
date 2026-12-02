import { NextRequest, NextResponse } from "next/server";
import { runAllAutomations } from "@/lib/automations";
import { runAllSequences } from "@/lib/sequences";
import { isNewsletterSendingConfigured } from "@/lib/newsletter";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily run of every switched-on automation and sequence, triggered by
 * Vercel Cron (see vercel.json). Vercel sends `Authorization: Bearer
 * $CRON_SECRET`; without that secret the route refuses to run, so nobody
 * else can trigger it. Automations go first, then outreach sequences, which
 * skip weekends. All of them share the daily sending allowance.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "cron_not_configured" }, { status: 503 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!isNewsletterSendingConfigured()) return NextResponse.json({ error: "sending_not_configured" }, { status: 503 });
  const automations = await runAllAutomations();
  const sequences = await runAllSequences({ skipWeekends: true });
  return NextResponse.json({ results: automations, sequences });
}
