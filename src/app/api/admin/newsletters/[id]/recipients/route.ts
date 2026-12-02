import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/permissions";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { addRecipients, fetchHubspotListRecipients } from "@/lib/newsletter";
import { fetchCrmListRecipients } from "@/lib/crm-newsletter";

export const maxDuration = 60;

const schema = z.union([
  z.object({ source: z.literal("hubspot"), listId: z.string().trim().regex(/^\d+$/) }),
  z.object({ source: z.literal("crm"), listId: z.string().uuid() }),
  // One per line: email, optional venue name, optional first line (comma separated).
  z.object({ source: z.literal("paste"), text: z.string().min(3).max(200_000) }),
]);

/** Adds recipients from a HubSpot list or pasted lines. Duplicates are skipped. */
export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireNewsletterAdmin(request, true);
  if (auth.error) return auth.error;
  const c = await db.newsletterCampaign.findUnique({ where: { id: params.id } });
  if (!c) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (c.status === "sent") return NextResponse.json({ error: "already_sent" }, { status: 400 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "invalid_request" }, { status: 400 });

  let rows: { email: string; venueName?: string | null; firstLine?: string | null; hubspotContactId?: string | null }[];
  let skippedCompanies = 0;
  let sourceLabel = "pasted list";
  if (parsed.data.source === "crm") {
    const found = await fetchCrmListRecipients(parsed.data.listId);
    if (!found) return NextResponse.json({ error: "list_not_found" }, { status: 404 });
    rows = found.rows;
    skippedCompanies = found.skippedCompanies;
    sourceLabel = `CRM list "${found.name}"`;
  } else if (parsed.data.source === "hubspot") {
    sourceLabel = `HubSpot list ${parsed.data.listId}`;
    try {
      rows = await fetchHubspotListRecipients(parsed.data.listId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "hubspot_error";
      return NextResponse.json({ error: msg.startsWith("hubspot_not_configured") ? "hubspot_not_configured" : "hubspot_error", detail: msg }, { status: 502 });
    }
  } else {
    rows = parsed.data.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => {
        const [email, venueName, ...rest] = l.split(",");
        return { email: email ?? "", venueName: venueName ?? null, firstLine: rest.join(",") || null };
      });
  }

  const result = await addRecipients(c.id, rows);
  await writeAuditLog({
    adminId: auth.admin.id,
    action: "newsletter.import",
    targetType: "NewsletterCampaign",
    targetId: c.id,
    reason: sourceLabel,
    metadata: { found: rows.length, skippedCompanies, ...result },
  });
  return NextResponse.json({ found: rows.length, skippedCompanies, ...result });
}
