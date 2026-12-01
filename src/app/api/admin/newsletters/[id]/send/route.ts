import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { retryFailed, sendNextBatch } from "@/lib/newsletter";

export const maxDuration = 60;

const schema = z.object({ action: z.enum(["send_batch", "retry_failed"]) });

/**
 * Sends the next batch (up to the daily limit), or puts failed recipients
 * back in the queue. A person always presses the button: nothing sends on
 * its own.
 */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const c = await db.newsletterCampaign.findUnique({ where: { id: params.id }, select: { id: true, name: true } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  if (parsed.data.action === "retry_failed") {
    const requeued = await retryFailed(c.id);
    return NextResponse.json({ requeued });
  }

  const result = await sendNextBatch(c.id);
  if ("error" in result && result.error && !("sent" in result)) {
    const status = result.error === "not_found" ? 404 : result.error === "sending_not_configured" ? 503 : 409;
    return NextResponse.json({ error: result.error }, { status });
  }
  await writeAuditLog({
    adminId: auth.admin.id,
    action: "newsletter.send_batch",
    targetType: "NewsletterCampaign",
    targetId: c.id,
    reason: c.name,
    metadata: result,
  });
  return NextResponse.json(result);
}
