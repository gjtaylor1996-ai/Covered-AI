import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hashToken } from "@/lib/newsletter";
import { getSiteUrl } from "@/lib/site-url";

/**
 * Newsletter click tracking. Redirects only to one of the campaign's own
 * links (by position), never to a URL taken from the request, so it can't be
 * used as an open redirect. Unknown tokens go to the home page.
 */
export async function GET(_request: NextRequest, { params }: { params: { token: string; link: string } }) {
  const index = Number.parseInt(params.link, 10);
  try {
    const r = await db.newsletterRecipient.findUnique({
      where: { tokenHash: hashToken(params.token) },
      select: { id: true, firstClickedAt: true, firstOpenedAt: true, campaign: { select: { links: true } } },
    });
    const links = (r?.campaign.links ?? []) as string[];
    const target = Number.isInteger(index) ? links[index] : undefined;
    if (r && target) {
      const now = new Date();
      await db.$transaction([
        db.newsletterClick.create({ data: { recipientId: r.id, linkIndex: index } }),
        db.newsletterRecipient.update({
          where: { id: r.id },
          data: {
            clickCount: { increment: 1 },
            ...(r.firstClickedAt ? {} : { firstClickedAt: now }),
            // A click proves the email was opened, even if images were blocked.
            ...(r.firstOpenedAt ? {} : { firstOpenedAt: now }),
          },
        }),
      ]);
      return NextResponse.redirect(target, 302);
    }
  } catch {
    // fall through to the home page
  }
  return NextResponse.redirect(getSiteUrl(), 302);
}
