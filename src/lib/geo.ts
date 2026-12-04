// Distance between two postcode locations. Postcode level only, never live GPS
// (verification and data protection doc). Pure, so it is safe to import anywhere.

export interface Point {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_MI = 3958.8;

/** "se19gy " -> "SE1 9GY". Returns null if it isn't shaped like a full UK postcode. */
export function normalisePostcode(raw: string): string | null {
  const compact = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{1,2}[0-9][A-Z0-9]?[0-9][A-Z]{2}$/.test(compact)) return null;
  return `${compact.slice(0, -3)} ${compact.slice(-3)}`;
}

export function toPoint(row: { lat: number | null; lng: number | null }): Point | null {
  return row.lat === null || row.lng === null ? null : { lat: row.lat, lng: row.lng };
}

/** Straight-line (great circle) distance in miles. Not travel distance or time. */
export function straightLineMiles(a: Point, b: Point): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_MI * Math.asin(Math.min(1, Math.sqrt(h)));
}

/**
 * The only distance a venue ever sees, filters or ranks on: rounded up to the
 * next whole mile. An exact figure would let someone work out where a worker
 * lives by measuring from several places.
 */
export function roundedMiles(a: Point, b: Point): number {
  return Math.max(1, Math.ceil(straightLineMiles(a, b)));
}

export function formatMiles(miles: number): string {
  return `Within ${miles} mi`;
}
