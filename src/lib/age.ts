// Workers must be adults unless 16 and 17 year olds are switched on. Used when a date of birth is submitted for
// verification, and again before an admin approves or a venue offers a shift.
// Safe to import from client pages.

export const MIN_WORKER_AGE = 18;

export const UNDER_AGE_MESSAGE = `You must be ${MIN_WORKER_AGE} or over to work through Covered.`;

/** Today's date in London as YYYY-MM-DD, so a birthday counts from midnight UK time. */
function todayInLondon(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/**
 * Whole years of age for a YYYY-MM-DD date of birth, or null if it isn't a
 * real date, is in the future, or is implausibly old.
 */
export function ageFromDob(dob: string, now: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  const [ty, tm, td] = todayInLondon(now).split("-").map(Number) as [number, number, number];
  const age = ty - y - (tm < mo || (tm === mo && td < d) ? 1 : 0);
  return age < 0 || age > 120 ? null : age;
}

/** True only when the date of birth shows someone under the minimum age. */
export function isUnderAge(dob: string, now: Date = new Date()): boolean {
  const age = ageFromDob(dob, now);
  return age !== null && age < MIN_WORKER_AGE;
}

// 16 and 17 year olds. Only used when ALLOW_UNDER_18 is switched on (see
// config/business-rules.ts). Being 16 is not enough on its own: in England a
// young person must also be past compulsory school age.
export const YOUNG_WORKER_MIN_AGE = 16;

export const YOUNG_UNDER_AGE_MESSAGE = `You must be ${YOUNG_WORKER_MIN_AGE} or over, and have reached school leaving age, to work through Covered.`;

/**
 * The first day someone born on `dob` can leave school in England, as
 * YYYY-MM-DD: the last Friday in June of the school year (September to
 * August) in which they turn 16.
 */
export function schoolLeavingDate(dob: string): string | null {
  const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(dob);
  if (!m) return null;
  const year = Number(m[1]) + YOUNG_WORKER_MIN_AGE + (Number(m[2]) >= 9 ? 1 : 0);
  const june30 = new Date(Date.UTC(year, 5, 30));
  const backToFriday = (june30.getUTCDay() + 2) % 7;
  return new Date(Date.UTC(year, 5, 30 - backToFriday)).toISOString().slice(0, 10);
}

/** "young" means 16 or 17 and past school leaving date. "unknown" means no usable date of birth. */
export type AgeGroup = "adult" | "young" | "too_young" | "unknown";

export function ageGroup(dob: string | null, on: Date = new Date()): AgeGroup {
  if (dob === null) return "unknown";
  const age = ageFromDob(dob, on);
  if (age === null) return "unknown";
  if (age >= MIN_WORKER_AGE) return "adult";
  const leaving = schoolLeavingDate(dob);
  return age >= YOUNG_WORKER_MIN_AGE && leaving !== null && todayInLondon(on) >= leaving ? "young" : "too_young";
}

/** The date someone born on `dob` turns 18 (29 February rolls to 1 March). */
export function adulthoodDate(dob: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]) + MIN_WORKER_AGE, Number(m[2]) - 1, Number(m[3])));
}
