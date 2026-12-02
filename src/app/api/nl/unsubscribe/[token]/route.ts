import { NextRequest, NextResponse } from "next/server";
import { unsubscribeToken } from "@/lib/email-tracking";

/**
 * Unsubscribe from newsletters and automations. POST only: used by the
 * button on /unsubscribe and by mail apps' built-in "Unsubscribe" (RFC 8058
 * one-click, via the List-Unsubscribe-Post header). A GET does nothing, so
 * link scanners that open every URL in an email can't unsubscribe people.
 */
export async function POST(_request: NextRequest, { params }: { params: { token: string } }) {
  const ok = await unsubscribeToken(params.token);
  if (!ok) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
