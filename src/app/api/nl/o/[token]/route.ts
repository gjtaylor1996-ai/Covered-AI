import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { hashToken } from "@/lib/newsletter";

// 1x1 transparent GIF.
const GIF = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");

/** Newsletter open tracking. Always returns the image, whatever happens. */
export async function GET(_request: NextRequest, { params }: { params: { token: string } }) {
  try {
    const r = await db.newsletterRecipient.findUnique({ where: { tokenHash: hashToken(params.token) }, select: { id: true, firstOpenedAt: true } });
    if (r) {
      await db.newsletterRecipient.update({
        where: { id: r.id },
        data: { openCount: { increment: 1 }, ...(r.firstOpenedAt ? {} : { firstOpenedAt: new Date() }) },
      });
    }
  } catch {
    // never let tracking break the email
  }
  return new Response(new Uint8Array(GIF), {
    headers: { "Content-Type": "image/gif", "Cache-Control": "no-store, no-cache, must-revalidate, private" },
  });
}
