import type { WorkerRoleKey } from "@/lib/types";

// Match score, spec §2.2:
//   match_score = 0.5*reliability + 0.3*distance_component + 0.2*experience_component
// Distance is the rounded straight-line figure from src/lib/geo.ts, so the
// score can't leak anything finer than the venue already sees. When either
// postcode can't be located the term sits halfway: no reward, no full penalty.
// Distance affects search ranking only, never the Reliability Score (spec §2.1).
export function computeMatchScore(params: {
  reliabilityScore: number | null;
  yearsExperience: number;
  distanceMi: number | null;
}): number {
  const reliabilityComponent = params.reliabilityScore ?? 50; // "rising" = unproven, not zero
  const distanceComponent = params.distanceMi === null ? 50 : Math.max(0, ((30 - params.distanceMi) / 30) * 100);
  const experienceComponent = Math.min((params.yearsExperience / 12) * 100, 100);

  return Math.round(0.5 * reliabilityComponent + 0.3 * distanceComponent + 0.2 * experienceComponent);
}

// "Kitchen roles" grouping from the prototype's quick action
// (covered.html, applyQuickAction('kitchen') -> f-role = '__kitchen__').
// Matching the prototype's own grouping rather than inventing one.
export const KITCHEN_ROLES: WorkerRoleKey[] = [
  "HeadChef",
  "SousChef",
  "ChefDePartie",
  "CommisChef",
  "KitchenPorter",
];

export const KITCHEN_ROLE_GROUP = "__kitchen__";
