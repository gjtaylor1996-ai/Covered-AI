import { splitClicks } from "@/lib/click-filter";
import type { CrmKind, CrmLegalForm, CrmStage, Prisma } from "@prisma/client";
import { db } from "@/lib/db";

// Covered's CRM (admin only). Companies and contacts, a timeline, and saved
// lists. Pure helpers shared by the API routes and the signup sync.

export { STAGES, STAGE_LABELS, LEGAL_FORM_LABELS, KIND_LABELS, OUTREACH_STAGES } from "@/lib/crm-constants";
import { STAGES, STAGE_LABELS } from "@/lib/crm-constants";

export interface CompanyFilter {
  search?: string;
  kind?: CrmKind;
  stages?: CrmStage[];
  area?: string;
  venueType?: string;
  fitTier?: string;
  legalForm?: CrmLegalForm;
  hasEmail?: boolean;
}

/** A saved list or a table's filters, as a Prisma query. */
export function filterToWhere(f: CompanyFilter): Prisma.CrmCompanyWhereInput {
  const and: Prisma.CrmCompanyWhereInput[] = [];
  if (f.kind) and.push({ kind: f.kind });
  if (f.stages?.length) and.push({ stage: { in: f.stages } });
  if (f.area) and.push({ area: { equals: f.area, mode: "insensitive" } });
  if (f.venueType) and.push({ venueType: { equals: f.venueType, mode: "insensitive" } });
  if (f.fitTier) and.push({ fitTier: f.fitTier });
  if (f.legalForm) and.push({ legalForm: f.legalForm });
  if (f.hasEmail === true) and.push({ contacts: { some: {} } });
  if (f.hasEmail === false) and.push({ contacts: { none: {} } });
  if (f.search?.trim()) {
    const s = f.search.trim();
    and.push({
      OR: [
        { name: { contains: s, mode: "insensitive" } },
        { area: { contains: s, mode: "insensitive" } },
        { domain: { contains: s, mode: "insensitive" } },
        { contacts: { some: { email: { contains: s, mode: "insensitive" } } } },
      ],
    });
  }
  return and.length ? { AND: and } : {};
}

/** Reads a table's filters from a request's query string. */
export function parseFilter(sp: URLSearchParams): CompanyFilter {
  const stages = (sp.get("stage") ?? "").split(",").filter((x): x is CrmStage => (STAGES as string[]).includes(x));
  const kind = sp.get("kind");
  const legal = sp.get("legalForm");
  const hasEmail = sp.get("hasEmail");
  return {
    search: sp.get("search") ?? undefined,
    kind: kind === "venue" || kind === "education" ? kind : undefined,
    stages: stages.length ? stages : undefined,
    area: sp.get("area") || undefined,
    venueType: sp.get("venueType") || undefined,
    fitTier: sp.get("fitTier") || undefined,
    legalForm: legal === "unknown" || legal === "limited" || legal === "sole_trader" ? legal : undefined,
    hasEmail: hasEmail === "yes" ? true : hasEmail === "no" ? false : undefined,
  };
}

/** Distinct values for the filter drop-downs. */
export async function filterOptions() {
  const [areas, types, tiers] = await Promise.all([
    db.crmCompany.findMany({ where: { area: { not: null } }, distinct: ["area"], select: { area: true }, orderBy: { area: "asc" } }),
    db.crmCompany.findMany({ where: { venueType: { not: null } }, distinct: ["venueType"], select: { venueType: true }, orderBy: { venueType: "asc" } }),
    db.crmCompany.findMany({ where: { fitTier: { not: null } }, distinct: ["fitTier"], select: { fitTier: true }, orderBy: { fitTier: "asc" } }),
  ]);
  return {
    areas: areas.map((a) => a.area!).filter(Boolean),
    venueTypes: types.map((t) => t.venueType!).filter(Boolean),
    fitTiers: tiers.map((t) => t.fitTier!).filter(Boolean),
  };
}

export const normEmail = (e: string) => e.trim().toLowerCase();

/**
 * Keeps the CRM in step with a real app venue: creates (or adopts an
 * imported prospect of the same name) and moves its stage to match what the
 * venue has done. Never throws. The app is the source of truth for these
 * stages, but outreach notes, contacts and other fields are left alone.
 */
export async function syncVenueToCrm(venueId: string): Promise<void> {
  try {
    const venue = await db.venue.findUnique({
      where: { id: venueId },
      select: {
        id: true, name: true, createdAt: true, onboardingCompletedAt: true, stripeCustomerId: true,
        members: { where: { role: "owner" }, take: 1, select: { user: { select: { email: true } } } },
      },
    });
    if (!venue) return;
    const [shiftsPosted, shiftsCompleted] = await Promise.all([
      db.shift.count({ where: { venueId } }),
      db.shift.count({ where: { venueId, status: "completed" } }),
    ]);
    // The same milestones the HubSpot sync used: the furthest one reached.
    // A Stripe customer exists once card set-up starts ("payment started").
    const stage: CrmStage =
      shiftsCompleted > 0 ? "first_shift_completed"
      : shiftsPosted > 0 ? "first_shift_posted"
      : venue.stripeCustomerId ? "payment_started"
      : venue.onboardingCompletedAt ? "onboarded"
      : "signed_up";

    let company = await db.crmCompany.findUnique({ where: { venueId } });
    if (!company) {
      // Adopt an imported prospect with the same name instead of duplicating it.
      company = await db.crmCompany.findFirst({
        where: { venueId: null, kind: "venue", name: { equals: venue.name, mode: "insensitive" } },
      });
    }
    const previousStage = company?.stage;
    const data = { venueId, stage, shiftsPosted, shiftsCompleted, signedUpAt: venue.createdAt };
    if (company) company = await db.crmCompany.update({ where: { id: company.id }, data });
    else company = await db.crmCompany.create({ data: { name: venue.name, kind: "venue", source: "app_signup", ...data } });

    if (previousStage !== stage) {
      await db.crmActivity.create({
        data: {
          companyId: company.id,
          type: previousStage ? "stage_change" : "signup",
          body: previousStage ? `Stage: ${STAGE_LABELS[previousStage]} to ${STAGE_LABELS[stage]}` : "Signed up to Covered",
        },
      });
    }

    const email = venue.members[0]?.user.email;
    if (email) {
      await db.crmContact.upsert({
        where: { email: normEmail(email) },
        create: { email: normEmail(email), companyId: company.id, source: "app_signup" },
        update: { companyId: company.id },
      });
    }
  } catch (err) {
    console.error("[crm] venue sync failed", venueId, err);
  }
}

export interface TimelineItem {
  id: string;
  at: Date;
  kind: "note" | "stage_change" | "replied" | "do_not_email" | "signup" | "imported" | "task_done" | "email";
  title: string;
  detail?: string | null;
  contactEmail?: string | null;
  opened?: boolean;
  clicked?: boolean;
  unsubscribed?: boolean;
}

/** Notes, stage changes and every email sent to the given addresses, newest first. */
export async function buildTimeline(where: { companyId?: string; contactId?: string }, emails: string[]): Promise<TimelineItem[]> {
  const activities = await db.crmActivity.findMany({
    where: where.companyId
      ? { OR: [{ companyId: where.companyId }, { contact: { companyId: where.companyId } }] }
      : { contactId: where.contactId },
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { contact: { select: { email: true } } },
  });
  const [newsletters, automations, sequences] = emails.length
    ? await Promise.all([
        db.newsletterRecipient.findMany({
          where: { email: { in: emails }, sentAt: { not: null } },
          select: { id: true, email: true, sentAt: true, firstOpenedAt: true, unsubscribedAt: true, clicks: { select: { linkIndex: true, createdAt: true } }, campaign: { select: { subject: true } } },
        }),
        db.automationSend.findMany({
          where: { email: { in: emails }, status: "sent" },
          select: { id: true, email: true, sentAt: true, firstOpenedAt: true, unsubscribedAt: true, clicks: { select: { linkIndex: true, createdAt: true } }, automation: { select: { name: true, template: { select: { subject: true } } } } },
        }),
        db.sequenceSend.findMany({
          where: { email: { in: emails }, status: "sent" },
          select: {
            id: true, email: true, sentAt: true, position: true, firstOpenedAt: true, unsubscribedAt: true, clicks: { select: { linkIndex: true, createdAt: true } },
            enrollment: { select: { sequence: { select: { name: true, steps: { select: { position: true, template: { select: { subject: true } } } } } } } },
          },
        }),
      ])
    : [[], [], []];

  const items: TimelineItem[] = [
    ...activities.map((a): TimelineItem => ({
      id: a.id, at: a.createdAt, kind: a.type, title: titleFor(a.type), detail: a.body, contactEmail: a.contact?.email ?? null,
    })),
    ...newsletters.map((n): TimelineItem => ({
      id: n.id, at: n.sentAt!, kind: "email", title: `Newsletter: ${n.campaign.subject}`, contactEmail: n.email,
      opened: Boolean(n.firstOpenedAt), clicked: splitClicks(n.sentAt, n.clicks).real.length > 0, unsubscribed: Boolean(n.unsubscribedAt),
    })),
    ...automations.map((a): TimelineItem => ({
      id: a.id, at: a.sentAt!, kind: "email", title: `Automated email: ${a.automation.template.subject}`, detail: a.automation.name, contactEmail: a.email,
      opened: Boolean(a.firstOpenedAt), clicked: splitClicks(a.sentAt, a.clicks).real.length > 0, unsubscribed: Boolean(a.unsubscribedAt),
    })),
    ...sequences.map((q): TimelineItem => ({
      id: q.id, at: q.sentAt!, kind: "email",
      title: `Sequence email ${q.position + 1}: ${q.enrollment.sequence.steps.find((s) => s.position === q.position)?.template.subject ?? ""}`,
      detail: q.enrollment.sequence.name, contactEmail: q.email,
      opened: Boolean(q.firstOpenedAt), clicked: splitClicks(q.sentAt, q.clicks).real.length > 0, unsubscribed: Boolean(q.unsubscribedAt),
    })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 200);
}

function titleFor(t: string): string {
  switch (t) {
    case "note": return "Note";
    case "stage_change": return "Stage changed";
    case "replied": return "Replied";
    case "do_not_email": return "Marked do not email";
    case "signup": return "Signed up";
    case "imported": return "Imported";
    case "task_done": return "Task done";
    default: return t;
  }
}

/** Which of these addresses can't be emailed (unsubscribed, bounced, complained, or asked us to stop). */
export async function suppressedSet(emails: string[]): Promise<Map<string, string>> {
  if (emails.length === 0) return new Map();
  const rows = await db.emailSuppression.findMany({ where: { email: { in: emails } }, select: { email: true, reason: true } });
  return new Map(rows.map((r) => [r.email, r.reason]));
}
