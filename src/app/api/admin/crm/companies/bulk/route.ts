import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { OUTREACH_STAGES, STAGES } from "@/lib/crm";

const schema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(500),
  stage: z.enum(STAGES as [string, ...string[]]).optional(),
  legalForm: z.enum(["unknown", "limited", "sole_trader"]).optional(),
});

/** Changes the stage or legal form of the selected companies in one go. */
export async function POST(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.stage && !parsed.data.legalForm)) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const { ids, stage, legalForm } = parsed.data;
  if (stage && !(OUTREACH_STAGES as string[]).includes(stage)) return NextResponse.json({ error: "app_stage" }, { status: 400 });
  // Signed-up venues take their stage from what they do in the app, so a
  // bulk stage change leaves them alone.
  const result = await db.crmCompany.updateMany({
    where: { id: { in: ids }, ...(stage ? { venueId: null } : {}) },
    data: { ...(stage ? { stage: stage as never } : {}), ...(legalForm ? { legalForm } : {}) },
  });
  await writeAuditLog({
    adminId: auth.admin.id, action: "crm.bulk_update", targetType: "CrmCompany", targetId: "bulk",
    reason: `${result.count} companies`, metadata: { stage: stage ?? null, legalForm: legalForm ?? null },
  });
  return NextResponse.json({ updated: result.count });
}
