import { localDate, plain, redact, ts } from '../../../../server/src/core/adapter.ts';
import { inBounds, type CityEvent, type EventKind } from '../../../../shared/model.ts';

/** A record of the City of Cape Town's service alerts feed, as published (v1.3). Any of it can be missing. */
export interface Alert {
  Id: number | string; service_area?: string | null; title?: string | null; description?: string | null; area?: string | null; location?: string | null;
  publish_date?: string | null; effective_date?: string | null; expiry_date?: string | null; start_timestamp?: string | null; forecast_end_timestamp?: string | null;
  planned?: boolean; summary?: string | null; status?: string | null; geospatial_footprint?: string | null;
}
type Ring = [lat: number, lon: number][];

/** The largest outer ring of a WKT polygon or multipolygon, thinned, with its centre. */
export function footprint(wkt: string | null | undefined): { lat: number; lon: number; ring: Ring; km: number } | undefined {
  let best: { lat: number; lon: number; ring: Ring; area: number } | undefined;
  for (const m of String(wkt ?? '').matchAll(/\(\(\s*([^()]+)\)/g)) {
    const r = m[1].split(',').map((p) => { const [lon, lat] = p.trim().split(/\s+/).map(Number); return [lat, lon] as [number, number]; });
    if (r.length < 4 || r.some((p) => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) continue;
    // centre by area, worked from the first corner so small shapes keep their precision
    const [y0, x0] = r[0]; let a = 0, cx = 0, cy = 0;
    for (let i = 0; i + 1 < r.length; i++) { const ax = r[i][1] - x0, ay = r[i][0] - y0, bx = r[i + 1][1] - x0, by = r[i + 1][0] - y0, k = ax * by - bx * ay; a += k; cx += (ax + bx) * k; cy += (ay + by) * k; }
    if (!a || (best && Math.abs(a) <= best.area)) continue;
    best = { lat: y0 + cy / (3 * a), lon: x0 + cx / (3 * a), ring: r, area: Math.abs(a) };
  }
  if (!best) return undefined;
  const la = best.ring.map((p) => p[0]), lo = best.ring.map((p) => p[1]), step = Math.ceil(best.ring.length / 120);
  const ring = best.ring.filter((_, i) => i % step === 0 || i === best!.ring.length - 1).map(([a, b]) => [+a.toFixed(5), +b.toFixed(5)] as [number, number]);
  return { lat: best.lat, lon: best.lon, ring, km: Math.max((Math.max(...la) - Math.min(...la)) * 111, (Math.max(...lo) - Math.min(...lo)) * 92) };
}

const KINDS: [RegExp, EventKind, string][] = [[/electric/i, 'power-outage', 'Electricity'], [/water|sanitation|sewer/i, 'water-main', 'Water'], [/road|traffic|transport/i, 'construction', 'Roads']];
const place = (s: string) => s.toLowerCase().replace(/(^|[\s\-/(])([a-z])/g, (_, a, b) => a + b.toUpperCase());

/** One alert as an event, or nothing when it is over. */
export function toEvent(a: Alert, source: string, now: number): CityEvent | undefined {
  if (/resolved|closed|complete|cancel/i.test(a.status ?? '')) return undefined;
  const expiry = ts(a.expiry_date), forecast = ts(a.forecast_end_timestamp), start = ts(a.start_timestamp) ?? ts(a.effective_date), t = ts(a.publish_date) ?? start ?? now;
  if (expiry && expiry < now) return undefined;
  // "Roads & Stormwater" is roads: that test comes before water
  const service = plain(a.service_area, 60), [, kind, short] = (/road/i.test(service) ? KINDS[2] : KINDS.find(([rx]) => rx.test(service))) ?? [null, 'public-works' as EventKind, service || 'City'];
  const where = place(plain(a.area, 60)), f = footprint(a.geospatial_footprint);
  // a shape wider than a district says "somewhere in the city": listed, and not pinned to a spot
  const spot = f && f.km < 25 && inBounds(f.lat, f.lon) ? f : undefined;
  const title = redact(plain(a.title, 90)) || 'Service alert', text = redact(plain(a.description || a.summary, 320)), at = redact(plain(a.location, 140));
  return {
    id: `${source}:${a.Id}`, kind, source, basis: a.planned ? 'scheduled' : 'observed', title: `${short}: ${title}${where ? `, ${where}` : ''}`,
    detail: [at, text, a.status ? `Status: ${plain(a.status, 40)}` : ''].filter(Boolean).join('. ').replace(/\.\.\s/g, '. '), place: where || undefined,
    lat: spot && +spot.lat.toFixed(5), lon: spot && +spot.lon.toFixed(5), t, start, end: forecast && forecast > now ? forecast : undefined, expires: now + 3 * 3600e3,
    severity: a.planned ? 0 : kind === 'power-outage' || kind === 'water-main' ? 1 : 0, url: 'https://www.capetown.gov.za/servicerequests',
    props: { service, status: a.status ?? undefined, planned: !!a.planned, day: localDate(t), ...(spot && { polygon: spot.ring, approx: true }) },
  };
}
