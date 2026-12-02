import { NextRequest, NextResponse } from "next/server";
import { recordClick } from "@/lib/email-tracking";
import { getSiteUrl } from "@/lib/site-url";

/**
 * Click tracking for newsletters and automations. Redirects only to one of
 * that email's own links (by position), never to a URL taken from the
 * request, so it can't be used as an open redirect. Unknown tokens or
 * positions go to the home page.
 */
export async function GET(_request: NextRequest, { params }: { params: { token: string; link: string } }) {
  try {
    const target = await recordClick(params.token, Number.parseInt(params.link, 10));
    if (target) return NextResponse.redirect(target, 302);
  } catch {
    // fall through to the home page
  }
  return NextResponse.redirect(getSiteUrl(), 302);
}
