// Rules for shifts worked by 16 and 17 year olds. Pure functions and wording
// only, so client pages can import this file.

import type { WorkerRoleKey } from "@/lib/types";

// Legal limits for young workers. Deliberately not configurable.
const MAX_DAY_MINUTES = 8 * 60;
const MAX_WEEK_MINUTES = 40 * 60;
const MIN_DAILY_REST_MINUTES = 12 * 60;
const NIGHT_BAN_ENDS = 4 * 60; // no work from midnight to 4am

export interface YoungShiftConfig {
  allowedRoles: WorkerRoleKey[];
  earliestStart: string; // "HH:MM"
  latestEnd: string; // "HH:MM"
}

export interface ShiftSlot {
  date: Date; // midnight UTC of the shift's day
  startTime: string;
  endTime: string;
}

export type YoungShiftProblem =
  | "under18_role"
  | "under18_hours"
  | "under18_daily_hours"
  | "under18_weekly_hours"
  | "under18_days_off"
  | "under18_daily_rest";

export function youngProblemMessage(problem: YoungShiftProblem, config: YoungShiftConfig): string {
  switch (problem) {
    case "under18_role":
      return "This role isn't open to 16 and 17 year olds.";
    case "under18_hours":
      return `16 and 17 year olds can only be booked for shifts between ${config.earliestStart} and ${config.latestEnd}.`;
    case "under18_daily_hours":
      return "This would take an under-18 over 8 hours of work in a day.";
    case "under18_weekly_hours":
      return "This would take an under-18 over 40 hours of work in the week.";
    case "under18_days_off":
      return "An under-18 needs two days off in a row each week (Monday to Sunday).";
    case "under18_daily_rest":
      return "An under-18 needs 12 hours' rest between working days.";
  }
}

/** What a venue must confirm before offering a shift to a 16 or 17 year old. */
export const YOUNG_VENUE_CHECKLIST = [
  "We have assessed the risks of this shift for a young worker.",
  "A named adult will supervise them for the whole shift.",
  "They won't work behind a bar. Any alcohol sale they make will be approved by a responsible adult.",
  "They will get a 30 minute break if the shift is longer than 4 and a half hours.",
  "We have asked about other work and study this week, and this shift fits within the limits for under-18s.",
];

export const YOUNG_WORKER_NOTICE =
  "Because you're under 18, you can only be offered some roles and daytime or evening hours, with limits on how long and how often you work. Venues are told you're 16 or 17, not your date of birth, and your CV isn't shown to them. Covered doesn't give under-18s a Reliability Score.";

function minutes(time: string): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(time) ?? /^(24):(00)$/.exec(time);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const dayNumber = (date: Date) => Math.floor(date.getTime() / 86_400_000);
// Day 0 (1 January 1970) was a Thursday, so Monday is 0 and Sunday is 6.
const weekday = (day: number) => (day + 3) % 7;

function span(slot: ShiftSlot): { day: number; start: number; end: number } | null {
  const start = minutes(slot.startTime);
  let end = minutes(slot.endTime);
  if (start === null || end === null) return null;
  if (end <= start) end += 24 * 60; // runs past midnight
  return { day: dayNumber(slot.date), start, end };
}

/**
 * Why a 16 or 17 year old can't take this shift, or null if they can.
 * `others` are their other shifts around the same dates. Covered can only
 * count shifts booked through Covered.
 */
export function checkYoungShift(
  config: YoungShiftConfig,
  role: WorkerRoleKey,
  shift: ShiftSlot,
  others: ShiftSlot[]
): YoungShiftProblem | null {
  if (!config.allowedRoles.includes(role)) return "under18_role";

  const proposed = span(shift);
  const earliest = minutes(config.earliestStart);
  const latest = minutes(config.latestEnd);
  if (!proposed || earliest === null || latest === null) return "under18_hours";
  // Whatever the configured window says, never before 4am or past midnight.
  if (proposed.start < Math.max(earliest, NIGHT_BAN_ENDS) || proposed.end > Math.min(latest, 24 * 60)) {
    return "under18_hours";
  }

  const known = others.map(span).filter((s): s is NonNullable<ReturnType<typeof span>> => s !== null);
  const length = (s: { start: number; end: number }) => s.end - s.start;
  const total = (list: typeof known) => list.reduce((sum, s) => sum + length(s), 0);

  if (length(proposed) + total(known.filter((s) => s.day === proposed.day)) > MAX_DAY_MINUTES) {
    return "under18_daily_hours";
  }

  const monday = proposed.day - weekday(proposed.day);
  const thisWeek = known.filter((s) => s.day >= monday && s.day < monday + 7);
  if (length(proposed) + total(thisWeek) > MAX_WEEK_MINUTES) return "under18_weekly_hours";

  const worked = new Set([...thisWeek, proposed].map((s) => s.day - monday));
  if (![0, 1, 2, 3, 4, 5].some((d) => !worked.has(d) && !worked.has(d + 1))) return "under18_days_off";

  const tooClose = known.some((other) => {
    if (other.day === proposed.day) return false;
    const [first, second] = other.day < proposed.day ? [other, proposed] : [proposed, other];
    const gap = (second.day - first.day) * 24 * 60 + second.start - first.end;
    return gap < MIN_DAILY_REST_MINUTES;
  });
  return tooClose ? "under18_daily_rest" : null;
}
