// Email security software often loads a message's images and follows its links
// before (or as) it arrives. Those visits are still recorded, but are separated
// from likely real opens and clicks wherever results are shown. This is a
// judgement from timing alone, so it can be wrong in both directions. Safe to
// import from client pages.

/** Any open or click this soon after sending is treated as automatic. */
export const AUTO_SECONDS = 60;

export function isTooSoon(sentAt: Date | null, at: Date): boolean {
  return sentAt !== null && at.getTime() - sentAt.getTime() < AUTO_SECONDS * 1000;
}
/** This many different links clicked inside the window below is treated as automatic. */
export const BURST_LINKS = 3;
export const BURST_SECONDS = 10;

export interface ClickRecord {
  linkIndex: number;
  createdAt: Date;
}

/** Splits one recipient's clicks on one email into likely real and likely automatic. */
export function splitClicks<C extends ClickRecord>(sentAt: Date | null, clicks: C[]): { real: C[]; automatic: C[] } {
  const sorted = [...clicks].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const auto = sorted.map((c) => isTooSoon(sentAt, c.createdAt));
  sorted.forEach((first, i) => {
    const links = new Set<number>();
    let end = i;
    while (end < sorted.length && sorted[end]!.createdAt.getTime() - first.createdAt.getTime() <= BURST_SECONDS * 1000) {
      links.add(sorted[end]!.linkIndex);
      end++;
    }
    if (links.size >= BURST_LINKS) auto.fill(true, i, end);
  });
  return { real: sorted.filter((_, i) => !auto[i]), automatic: sorted.filter((_, i) => auto[i]) };
}

/** The columns needed to judge a send's opens and clicks. */
export const ENGAGEMENT_SELECT = {
  sentAt: true,
  firstOpenedAt: true,
  openCount: true,
  laterOpenedAt: true,
  laterOpenCount: true,
  clicks: { select: { linkIndex: true, createdAt: true } },
} as const;

export interface Engagement {
  sentAt: Date | null;
  firstOpenedAt: Date | null;
  openCount: number;
  laterOpenedAt: Date | null;
  laterOpenCount: number;
  clicks: ClickRecord[];
}

/**
 * A send's likely real opens and clicks. An open counts if the tracking image
 * loaded after the automatic window, or if there was a likely real click.
 */
export function judge(row: Engagement) {
  const { real, automatic } = splitClicks(row.sentAt, row.clicks);
  // If even the first open came late, every image load was late. Otherwise only
  // the ones recorded as late count.
  const allLate = row.openCount > 0 && row.firstOpenedAt !== null && !isTooSoon(row.sentAt, row.firstOpenedAt);
  const imageOpenedAt = allLate ? row.firstOpenedAt : row.laterOpenedAt;
  const clickedAt = real[0]?.createdAt ?? null;
  const openedAt = imageOpenedAt && clickedAt ? (imageOpenedAt < clickedAt ? imageOpenedAt : clickedAt) : imageOpenedAt ?? clickedAt;
  return {
    openedAt,
    openCount: allLate ? row.openCount : row.laterOpenCount,
    automaticOpenOnly: openedAt === null && row.firstOpenedAt !== null,
    clickedAt,
    clickCount: real.length,
    automaticClicks: automatic.length,
  };
}

/** Replaces a send's stored figures with the likely real ones, ready to show. */
export function withLikelyReal<T extends Engagement>(row: T) {
  const { clicks, laterOpenedAt, laterOpenCount, ...rest } = row;
  const j = judge(row);
  return {
    ...rest,
    firstOpenedAt: j.openedAt,
    openCount: j.openCount,
    automaticOpenOnly: j.automaticOpenOnly,
    firstClickedAt: j.clickedAt,
    clickCount: j.clickCount,
    automaticClicks: j.automaticClicks,
  };
}

/** Of the sends that recorded anything: how many are likely real, and how many only automatic. */
export function countEngagement(rows: Engagement[]) {
  const totals = { opened: 0, openedAutomaticOnly: 0, clicked: 0, automaticOnly: 0 };
  for (const row of rows) {
    const j = judge(row);
    if (j.openedAt) totals.opened++;
    else if (j.automaticOpenOnly) totals.openedAutomaticOnly++;
    if (j.clickedAt) totals.clicked++;
    else if (j.automaticClicks) totals.automaticOnly++;
  }
  return totals;
}
