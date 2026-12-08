// Server-side checks for 16 and 17 year olds. The date of birth is stored
// encrypted; only an age group ever leaves this file.

import { db } from "@/lib/db";
import { getBusinessRules } from "@/config/business-rules";
import { decryptNullable } from "@/lib/field-encryption";
import { ageGroup, UNDER_AGE_MESSAGE, YOUNG_UNDER_AGE_MESSAGE, type AgeGroup } from "@/lib/age";
import { checkYoungShift, youngProblemMessage, type ShiftSlot, type YoungShiftProblem } from "@/lib/young-worker-rules";
import type { ShiftStatus } from "@prisma/client";
import type { WorkerRoleKey } from "@/lib/types";

export function workerAgeGroup(storedDob: string | null, on: Date = new Date()): AgeGroup {
  let dob: string | null;
  try {
    dob = decryptNullable(storedDob);
  } catch (e) {
    // Unreadable record: leave this worker out, without breaking search for everyone else.
    console.error("Could not read a stored date of birth", e);
    return "too_young";
  }
  return ageGroup(dob === null ? null : dob.slice(0, 10), on);
}

/**
 * Whether the stored date of birth allows someone to be found and booked
 * today. With under-18s switched off, an unknown date of birth is left to the
 * admin's verification decision, as before. With them switched on, it must be
 * on record, so a child can't be mistaken for an adult.
 */
export function ageAllowsWork(storedDob: string | null): boolean {
  const group = workerAgeGroup(storedDob);
  if (getBusinessRules().youngWorkers.enabled) return group === "adult" || group === "young";
  return group === "adult" || group === "unknown";
}

/** For a date of birth being submitted now: the error to return, or null if it's old enough. */
export function submittedDobError(dob: string): { error: "under_age"; message: string } | null {
  const group = ageGroup(dob);
  const { enabled } = getBusinessRules().youngWorkers;
  if (group === "adult" || (enabled && group === "young")) return null;
  return { error: "under_age", message: enabled ? YOUNG_UNDER_AGE_MESSAGE : UNDER_AGE_MESSAGE };
}

/** 16 or 17 today: gets the protective defaults (no score, no CV sharing, no hire requests). */
export function isUnder18(storedDob: string | null): boolean {
  const group = workerAgeGroup(storedDob);
  return group === "young" || group === "too_young";
}

const DAY_MS = 86_400_000;

async function surroundingShifts(
  workerId: string,
  date: Date,
  statuses: ShiftStatus[],
  excludeShiftId?: string
): Promise<ShiftSlot[]> {
  return db.shift.findMany({
    where: {
      workerId,
      ...(excludeShiftId ? { id: { not: excludeShiftId } } : {}),
      date: { gte: new Date(date.getTime() - 7 * DAY_MS), lte: new Date(date.getTime() + 7 * DAY_MS) },
      // An offer that has run out no longer counts.
      OR: [
        { status: { in: statuses.filter((s) => s !== "offered") } },
        ...(statuses.includes("offered") ? [{ status: "offered" as const, respondBy: { gt: new Date() } }] : []),
      ],
    },
    select: { date: true, startTime: true, endTime: true },
  });
}

export type Assignment =
  | { ok: true; young: boolean }
  | { ok: false; error: "worker_not_verified" | YoungShiftProblem; message?: string };

/**
 * Whether this worker can be offered, or accept, this shift as far as age is
 * concerned. `young` in a successful result means they'll be 16 or 17 on the
 * day, so the venue's confirmation is also needed.
 */
export async function checkAssignment(
  worker: { id: string; rightToWorkDob: string | null },
  role: WorkerRoleKey,
  shift: ShiftSlot,
  stage: "offer" | "accept",
  excludeShiftId?: string
): Promise<Assignment> {
  if (!ageAllowsWork(worker.rightToWorkDob)) return { ok: false, error: "worker_not_verified" };
  const { youngWorkers } = getBusinessRules();
  const onTheDay = workerAgeGroup(worker.rightToWorkDob, shift.date);
  if (!youngWorkers.enabled || onTheDay === "adult" || onTheDay === "unknown") return { ok: true, young: false };

  const statuses: ShiftStatus[] =
    stage === "offer" ? ["offered", "accepted", "confirmed", "completed"] : ["accepted", "confirmed", "completed"];
  const others = await surroundingShifts(worker.id, shift.date, statuses, excludeShiftId);
  const problem = checkYoungShift(youngWorkers, role, shift, others);
  return problem
    ? { ok: false, error: problem, message: youngProblemMessage(problem, youngWorkers) }
    : { ok: true, young: true };
}
