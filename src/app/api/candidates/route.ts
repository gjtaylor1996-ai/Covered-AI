import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSessionFromRequest } from "@/lib/auth";
import { getVenueMembership } from "@/lib/permissions";
import { getBusinessRules } from "@/config/business-rules";
import { computeMatchScore, KITCHEN_ROLES, KITCHEN_ROLE_GROUP } from "@/lib/matching";
import { verifiedWorkerWhere } from "@/lib/verification";
import { ageAllowsWork, checkAssignment, isUnder18 } from "@/lib/young-workers";
import { fillVenueLocations, fillWorkerLocations } from "@/lib/geocode";
import { roundedMiles, toPoint } from "@/lib/geo";
import type { WeeklyAvailability, WorkerRoleKey } from "@/lib/types";

// Spec §4: role, maxDistance, minExperience, minReliability, sort.
// Distance is worked out here from postcode locations. Venues get a rounded
// figure only, never a worker's postcode or coordinates. Workers who won't
// travel as far as this venue are left out. `role` also accepts the
// prototype's "__kitchen__" group (covered.html's quick actions) and
// `availability=weekend` matches its "Weekend cover" quick action. `shiftId`
// leaves out 16 and 17 year olds who couldn't be booked for that shift.
export async function GET(request: NextRequest) {
  const session = await getSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  }
  if (session.role !== "venue_admin") {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const membership = await getVenueMembership(session.userId);
  if (!membership) {
    return NextResponse.json({ error: "no_venue" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const role = searchParams.get("role");
  const minExperience = searchParams.get("minExperience");
  const minReliability = searchParams.get("minReliability");
  const maxDistance = Number.parseFloat(searchParams.get("maxDistance") ?? "");
  const sort = searchParams.get("sort"); // "match" (default) | "distance" | "reliability" | "experience"
  const availability = searchParams.get("availability"); // "weekend"
  const shiftId = searchParams.get("shiftId");

  const roleFilter =
    role === KITCHEN_ROLE_GROUP
      ? { primaryRole: { in: KITCHEN_ROLES } }
      : role
        ? { primaryRole: role as WorkerRoleKey }
        : {};

  const workers = await db.workerProfile.findMany({
    where: {
      ...roleFilter,
      ...(minExperience
        ? { yearsExperience: { gte: Number.parseFloat(minExperience) } }
        : {}),
      // A null (below-minimum, "rising") score doesn't satisfy a
      // minimum-reliability filter — Prisma's numeric comparison
      // against a nullable field already excludes nulls, so this falls
      // out naturally rather than needing a separate null check.
      ...(minReliability
        ? { reliabilityScore: { gte: Number.parseFloat(minReliability) } }
        : {}),
      // Suspended accounts (spec §8.2 admin action) shouldn't be
      // discoverable, even though they aren't rejected on any single
      // verification check.
      user: { suspendedAt: null },
      // Only workers with approved ID and right-to-work checks are
      // discoverable (plus DBS, for roles that require it) — spec §8.6.
      ...verifiedWorkerWhere(),
      // Spec §3.3: accepting a hire request removes the worker from
      // that venue's active casual search results — they're a direct
      // employee there now — while leaving their profile intact for
      // every other venue (this filter is venue-scoped, not global).
      hireRequests: { none: { venueId: membership.venueId, status: "accepted" } },
    },
    orderBy: sort === "experience" ? { yearsExperience: "desc" } : undefined,
    select: {
      id: true,
      name: true,
      primaryRole: true,
      yearsExperience: true,
      hourlyRate: true,
      // Used to work out distance, then removed before anything is returned.
      postcode: true,
      lat: true,
      lng: true,
      maxTravelDistanceMi: true,
      availability: true,
      // Score/tier only, never the raw shift log — data minimisation,
      // spec §7.
      reliabilityScore: true,
      reliabilityTier: true,
      shiftsCompleted: true,
      // Used only for the age checks below, then removed.
      rightToWorkDob: true,
      favouritedBy: { where: { venueId: membership.venueId }, select: { id: true } },
      cv: { select: { id: true } },
      // Badge only: venues learn THAT a past manager vouched for this
      // worker, never who or where (spec §7).
      references: { where: { status: "approved" }, select: { id: true }, take: 1 },
    },
  });

  const weekendMatches =
    availability === "weekend"
      ? workers.filter((w) => {
          const a = w.availability as unknown as WeeklyAvailability;
          return a.saturday?.enabled || a.sunday?.enabled;
        })
      : workers;

  // Age: leave out anyone too young, and any 16 or 17 year old who can't take
  // this shift (or, with no shift given, whose own role isn't open to them).
  const shift = shiftId
    ? await db.shift.findFirst({ where: { id: shiftId, venueId: membership.venueId } })
    : null;
  const { youngWorkers } = getBusinessRules();
  const ageChecked = await Promise.all(
    weekendMatches.map(async (w) => {
      if (!ageAllowsWork(w.rightToWorkDob)) return null;
      if (!isUnder18(w.rightToWorkDob)) return w;
      if (!shift) return youngWorkers.allowedRoles.includes(w.primaryRole) ? w : null;
      return (await checkAssignment(w, shift.role, shift, "offer", shift.id)).ok ? w : null;
    })
  );
  const available = ageChecked.filter((w): w is NonNullable<typeof w> => w !== null);

  const venue = { ...membership.venue };
  await Promise.all([fillVenueLocations([venue]), fillWorkerLocations(available)]);
  const venuePoint = toPoint(venue);

  const filtered = available
    .map((w) => {
      const workerPoint = toPoint(w);
      return { ...w, distanceMi: venuePoint && workerPoint ? roundedMiles(venuePoint, workerPoint) : null };
    })
    // The worker's own travel range. An unknown distance doesn't exclude.
    .filter((w) => w.distanceMi === null || w.distanceMi <= w.maxTravelDistanceMi)
    // The venue's distance filter. It needs a known distance to match, and is
    // only offered once the venue itself has a location.
    .filter((w) => !venuePoint || !(maxDistance > 0) || (w.distanceMi !== null && w.distanceMi <= maxDistance));

  const { minShiftsForScore, newWorkerMaxShiftValueCents } = getBusinessRules();
  const withMatchScore = filtered
    .map((w) => {
      const {
        availability: _availability,
        postcode: _postcode,
        lat: _lat,
        lng: _lng,
        maxTravelDistanceMi: _maxTravel,
        favouritedBy,
        cv,
        references,
        rightToWorkDob,
        ...rest
      } = w;
      // Venues learn only that someone is 16 or 17. No score and no CV for them.
      const under18 = isUnder18(rightToWorkDob);
      return {
        ...rest,
        ...(under18 ? { reliabilityScore: null, reliabilityTier: "rising" as const } : {}),
        under18,
        isFavourite: favouritedBy.length > 0,
        hasCv: !under18 && cv !== null,
        isReferenced: references.length > 0,
        matchScore: computeMatchScore(under18 ? { ...w, reliabilityScore: null } : w),
        // Cold-start flag, not spec: this worker can't be offered a
        // shift worth more than newWorkerMaxShiftValueCents (enforced
        // server-side in the offer endpoint) — surfaced here so venues
        // aren't surprised by the block. See business-rules.ts.
        isNewWorker: w.shiftsCompleted < minShiftsForScore,
      };
    })
    .sort((a, b) => {
      if (sort === "reliability") return (b.reliabilityScore ?? -1) - (a.reliabilityScore ?? -1);
      if (sort === "experience") return 0; // already ordered by the DB query
      if (sort === "distance") return (a.distanceMi ?? Infinity) - (b.distanceMi ?? Infinity) || b.matchScore - a.matchScore;
      return b.matchScore - a.matchScore; // default: best match first
    });

  return NextResponse.json({
    candidates: withMatchScore,
    newWorkerMaxShiftValueCents,
    venueLocated: venuePoint !== null,
  });
}
