// Workers must be adults. Used when a date of birth is submitted for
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
