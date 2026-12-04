import { db } from "@/lib/db";
import { normalisePostcode, type Point } from "@/lib/geo";

// Postcode -> lat/lng through postcodes.io (free, no key, UK open data). Only
// the postcode is sent: no name, email or id goes with it.

const BULK_LIMIT = 100;
const TIMEOUT_MS = 4000;

const apiBase = () => process.env.POSTCODE_API_URL || "https://api.postcodes.io";

export type PostcodeLookup =
  | { status: "found"; postcode: string; point: Point }
  /** Not a real postcode: ask the person to check it. */
  | { status: "unknown" }
  /** The lookup service couldn't be reached: save the postcode, locate it later. */
  | { status: "unavailable"; postcode: string };

interface ApiResult {
  latitude: number | null;
  longitude: number | null;
}

const pointFrom = (r: ApiResult | null | undefined): Point | null =>
  r && typeof r.latitude === "number" && typeof r.longitude === "number" ? { lat: r.latitude, lng: r.longitude } : null;

export async function lookupPostcode(raw: string): Promise<PostcodeLookup> {
  const postcode = normalisePostcode(raw);
  if (!postcode) return { status: "unknown" };
  try {
    const res = await fetch(`${apiBase()}/postcodes/${encodeURIComponent(postcode)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 404) return { status: "unknown" };
    if (!res.ok) return { status: "unavailable", postcode };
    const body = (await res.json()) as { result?: ApiResult };
    const point = pointFrom(body.result);
    // A real postcode with no coordinates (a few non-geographic ones).
    return point ? { status: "found", postcode, point } : { status: "unavailable", postcode };
  } catch {
    return { status: "unavailable", postcode };
  }
}

/**
 * What to write when someone saves a postcode. Returns null if it isn't a real
 * postcode. An unchanged, already located postcode is left alone.
 */
export async function postcodeUpdate(raw: string, current: { postcode: string; lat: number | null }) {
  if (raw === current.postcode && current.lat !== null) return {};
  const result = await lookupPostcode(raw);
  if (result.status === "unknown") return raw === current.postcode ? {} : null;
  return result.status === "found"
    ? { postcode: result.postcode, lat: result.point.lat, lng: result.point.lng }
    : { postcode: result.postcode, lat: null, lng: null };
}

/** Looks up many postcodes in one call. Anything not found is simply absent. */
async function lookupMany(postcodes: string[]): Promise<Map<string, Point>> {
  const found = new Map<string, Point>();
  if (postcodes.length === 0) return found;
  try {
    const res = await fetch(`${apiBase()}/postcodes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ postcodes }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return found;
    const body = (await res.json()) as { result?: { query: string; result: ApiResult | null }[] };
    for (const row of body.result ?? []) {
      const point = pointFrom(row.result);
      if (point) found.set(row.query, point);
    }
  } catch {
    // Locations stay empty and are tried again on a later search.
  }
  return found;
}

interface Locatable {
  id: string;
  postcode: string;
  lat: number | null;
  lng: number | null;
}

/**
 * Fills in coordinates for rows that have a postcode but no location yet
 * (saved before distance existed, or while the lookup service was down).
 * Updates the rows passed in and stores the result.
 */
async function fillLocations(rows: Locatable[], save: (id: string, point: Point) => Promise<unknown>) {
  const missing = rows
    .filter((r) => r.lat === null || r.lng === null)
    .flatMap((r) => {
      const postcode = normalisePostcode(r.postcode);
      return postcode ? [{ row: r, postcode }] : [];
    })
    .slice(0, BULK_LIMIT);
  const points = await lookupMany([...new Set(missing.map((m) => m.postcode))]);
  await Promise.all(
    missing.map(async ({ row, postcode }) => {
      const point = points.get(postcode);
      if (!point) return;
      row.lat = point.lat;
      row.lng = point.lng;
      await save(row.id, point);
    })
  );
}

export const fillWorkerLocations = (rows: Locatable[]) =>
  fillLocations(rows, (id, point) => db.workerProfile.update({ where: { id }, data: point }));

export const fillVenueLocations = (rows: Locatable[]) =>
  fillLocations(rows, (id, point) => db.venue.update({ where: { id }, data: point }));
