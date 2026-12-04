import { fillVenueLocations, fillWorkerLocations } from "@/lib/geocode";
import { roundedMiles, toPoint } from "@/lib/geo";

interface Located {
  id: string;
  postcode: string;
  lat: number | null;
  lng: number | null;
}

/**
 * Distance from a venue to one worker, and whether it is further than the
 * worker said they will travel. distanceMi is null when either location isn't
 * known; that never counts as out of range.
 */
export async function travelCheck(venue: Located, worker: Located & { maxTravelDistanceMi: number }) {
  await Promise.all([fillVenueLocations([venue]), fillWorkerLocations([worker])]);
  const from = toPoint(venue);
  const to = toPoint(worker);
  const distanceMi = from && to ? roundedMiles(from, to) : null;
  return { distanceMi, outOfRange: distanceMi !== null && distanceMi > worker.maxTravelDistanceMi };
}
