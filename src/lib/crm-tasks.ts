// Follow-up tasks: date handling shared by the task routes. A due date is a
// plain calendar day in UK time. It is stored at midday UTC so it can never
// slip to the day before or after, whatever the season or the server's clock.

/** Today's date in the UK, as YYYY-MM-DD. */
export function londonToday(now: Date = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
}

export function isDateString(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T12:00:00Z`).getTime());
}

/** YYYY-MM-DD to the stored value. */
export function dueFromString(s: string): Date {
  return new Date(`${s}T12:00:00Z`);
}

/** The stored value back to YYYY-MM-DD. */
export function dueToString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type TaskBucket = "overdue" | "today" | "upcoming" | "later" | "done";

/** Where a task sits: overdue, due today, in the next 7 days, or later. */
export function bucketOf(dueAt: Date, doneAt: Date | null, today: string = londonToday()): TaskBucket {
  if (doneAt) return "done";
  const due = dueToString(dueAt);
  if (due < today) return "overdue";
  if (due === today) return "today";
  if (due <= addDays(today, 7)) return "upcoming";
  return "later";
}
