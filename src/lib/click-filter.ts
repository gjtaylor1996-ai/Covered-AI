// Email security software often follows every link in a message before (or as) it
// arrives. Those visits are still recorded, but are separated from likely real
// clicks wherever results are shown. This is a judgement from timing alone, so it
// can be wrong in both directions. Safe to import from client pages.

/** Any click this soon after sending is treated as automatic. */
export const AUTO_CLICK_SECONDS = 60;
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
  const auto = sorted.map((c) => sentAt !== null && c.createdAt.getTime() - sentAt.getTime() < AUTO_CLICK_SECONDS * 1000);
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

/** Replaces a send's stored click figures with the likely real ones, and counts the rest. */
export function withRealClicks<T extends { sentAt: Date | null; clicks: ClickRecord[] }>(row: T) {
  const { clicks, ...rest } = row;
  const { real, automatic } = splitClicks(row.sentAt, clicks);
  return { ...rest, firstClickedAt: real[0]?.createdAt ?? null, clickCount: real.length, automaticClicks: automatic.length };
}

/** Of the sends that recorded any click: how many have a likely real one, and how many only automatic ones. */
export function countClickers(rows: { sentAt: Date | null; clicks: ClickRecord[] }[]): { clicked: number; automaticOnly: number } {
  let clicked = 0;
  let automaticOnly = 0;
  for (const row of rows) {
    if (!row.clicks.length) continue;
    if (splitClicks(row.sentAt, row.clicks).real.length) clicked++;
    else automaticOnly++;
  }
  return { clicked, automaticOnly };
}
