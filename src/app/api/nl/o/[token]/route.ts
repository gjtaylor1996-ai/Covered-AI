import { NextRequest } from "next/server";
import { recordOpen } from "@/lib/email-tracking";

// 1x1 transparent GIF.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Open tracking for newsletters and automations. Always returns the image. */
export async function GET(_request: NextRequest, { params }: { params: { token: string } }) {
  try {
    await recordOpen(params.token);
  } catch {
    // never let tracking break the email
  }
  return new Response(new Uint8Array(GIF), {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private" },
  });
}
