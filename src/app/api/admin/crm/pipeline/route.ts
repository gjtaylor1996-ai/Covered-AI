import { NextRequest, NextResponse } from "next/server";
import type { CrmKind, CrmStage, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { requireNewsletterAdmin } from "@/lib/newsletter-admin";
import { STAGES, filterToWhere, parseFilter } from "@/lib/crm";
import { londonToday, dueFromString } from "@/lib/crm-tasks";

const PER_COLUMN = 25;

/** The board's columns for each kind: outreach stages first, then the ones a venue reaches by using the app. */
const COLUMNS: Record<CrmKind, CrmStage[]> = {
  venue: ["prospect", "contacted", "in_conversation", "signed_up", "onboarded", "payment_started", "first_shift_posted", "first_shift_completed", "partnered", "not_a_fit"],
  education: ["prospect", "contacted", "in_conversation", "partnered", "not_a_fit"],
};

/**
 * The pipeline board: one column per stage with the company count and the
 * first 25 cards. Pass stage and skip to load more of one column. Cards show
 * open and overdue follow-up tasks.
 */
export async function GET(request: NextRequest) {
  const auth = await requireNewsletterAdmin(request, false);
  if (auth.error) return auth.error;
  const sp = new URL(request.url).searchParams;
  const kind: CrmKind = sp.get("kind") === "education" ? "education" : "venue";
  const base = filterToWhere({ ...parseFilter(sp), kind, stages: undefined });

  const only = sp.get("stage") as CrmStage | null;
  const skip = Math.max(0, Number.parseInt(sp.get("skip") ?? "0", 10) || 0);
  const stages = only && (STAGES as string[]).includes(only) ? [only] : COLUMNS[kind];

  const todayStart = dueFromString(londonToday());
  const columns = await Promise.all(
    stages.map(async (stage) => {
      const where: Prisma.CrmCompanyWhereInput = { AND: [base, { stage }] };
      const [count, rows] = await Promise.all([
        db.crmCompany.count({ where }),
        db.crmCompany.findMany({
          where,
          orderBy: stage === "prospect" ? [{ rank: { sort: "asc", nulls: "last" } }, { name: "asc" }] : [{ updatedAt: "desc" }],
          skip,
          take: PER_COLUMN,
          select: { id: true, name: true, area: true, venueType: true, fitTier: true, legalForm: true, venueId: true, _count: { select: { contacts: true } } },
        }),
      ]);
      const ids = rows.map((r) => r.id);
      const tasks = ids.length
        ? await db.crmTask.groupBy({ by: ["companyId"], where: { companyId: { in: ids }, doneAt: null }, _count: true })
        : [];
      const overdue = ids.length
        ? await db.crmTask.groupBy({ by: ["companyId"], where: { companyId: { in: ids }, doneAt: null, dueAt: { lt: todayStart } }, _count: true })
        : [];
      return {
        stage,
        count,
        cards: rows.map(({ _count, ...r }) => ({
          ...r,
          contacts: _count.contacts,
          openTasks: tasks.find((t) => t.companyId === r.id)?._count ?? 0,
          overdueTasks: overdue.find((t) => t.companyId === r.id)?._count ?? 0,
        })),
      };
    })
  );
  return NextResponse.json({ kind, columns, perColumn: PER_COLUMN });
}
