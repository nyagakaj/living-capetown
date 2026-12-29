import { bearing, localDate, localTime } from '../../../../server/src/core/adapter.ts';

export interface Train { id: string; name?: string; days?: number[]; from?: string; until?: string; link?: boolean; linkTo?: string; stops: [string, string][] }
export interface Service { id: string; name: string; color: string; source: string; hold?: string; trains: Train[] }
export interface Suspension { services: string[]; from: string; until: string; title: string; detail: string; url: string }
export interface Timetable { checked: string; services: Service[]; suspensions: Suspension[]; holidays?: string[] }
export interface Line { length: number; stops: Record<string, number>; line: [lat: number, lon: number, m: number][] }
export interface Rail { built: string; services: Record<string, Line> }
export interface Placed { id: string; service: Service; train: Train; lat: number; lon: number; heading: number; speed: number; to: string; next: string; at: number; standing: boolean }

const MIN = 60e3, DAY = 24 * 60 * MIN;
/** Trains stand at their first station before leaving, at each stop, and briefly after the last. Not published: for the picture only. */
const BEFORE = 5 * MIN, DWELL = 1 * MIN, AFTER = 2 * MIN;

/** The suspension in force for a service on a date (YYYY-MM-DD, first and last days included). */
export const suspended = (tt: Timetable, service: string, date: string) => tt.suspensions.find((s) => s.services.includes(service) && date >= s.from && date <= s.until);

/** The stops a train makes on a date, or undefined if it does not run. */
export function runs(tt: Timetable, s: Service, t: Train, date: string): [string, string][] | undefined {
  if (tt.holidays?.includes(date)) return undefined;
  if (s.hold || (t.from && date < t.from) || (t.until && date > t.until)) return undefined;
  if (t.days && !t.days.includes(new Date(date + 'T12:00:00Z').getUTCDay())) return undefined;
  if (!suspended(tt, s.id, date) || t.link) return t.stops;
  const cut = t.stops.findIndex((x) => x[0] === t.linkTo);
  return cut > 0 ? t.stops.slice(0, cut + 1) : undefined;
}

/** A point some metres along a line, with the way the track runs there. */
export function along(l: Line, m: number, forward: boolean) {
  const p = l.line; let a = 0, b = p.length - 1;
  while (b - a > 1) { const c = (a + b) >> 1; if (p[c][2] <= m) a = c; else b = c; }
  const f = Math.max(0, Math.min(1, (m - p[a][2]) / (p[b][2] - p[a][2] || 1))), h = bearing(p[a][0], p[a][1], p[b][0], p[b][1]);
  return { lat: p[a][0] + (p[b][0] - p[a][0]) * f, lon: p[a][1] + (p[b][1] - p[a][1]) * f, heading: forward ? h : (h + 180) % 360 };
}

/** Every train the timetable has on the rails at this moment. Yesterday's are looked at too, for those running past midnight. */
export function placed(tt: Timetable, rail: Rail, now: number): Placed[] {
  const out: Placed[] = [];
  for (const date of [localDate(now - DAY), localDate(now)]) for (const s of tt.services) {
    const l = rail.services[s.id]; if (!l) continue;
    for (const t of s.trains) {
      const all = runs(tt, s, t, date); if (!all) continue;
      let prev = -Infinity;
      const times = all.map(([n, hm]) => { let at = localTime(`${date} ${hm}`)!; while (at < prev) at += DAY; prev = at; return { n, at, m: l.stops[n] }; });
      const on = times.filter((x) => x.m !== undefined);
      // both ends must be on the traced line: a train is never drawn part of the way to a place we could not find
      if (on.length < 2 || times[0].m === undefined || times.at(-1)!.m === undefined) continue;
      const first = on[0], last = on.at(-1)!; if (now < first.at - BEFORE || now > last.at + AFTER) continue;
      let i = on.findIndex((x) => x.at > now); if (i < 0) i = on.length;
      const put = (m: number, fwd: boolean, speed: number, next: { n: string; at: number }, standing: boolean) =>
        out.push({ id: `${t.id}:${date}`, service: s, train: t, ...along(l, m, fwd), speed, to: last.n, next: next.n, at: next.at, standing });
      if (i === 0) { put(first.m, on[1].m > first.m, 0, first, true); continue; }
      if (i === on.length) { put(last.m, last.m > on[on.length - 2].m, 0, last, true); continue; }
      // the published time is when the train leaves, so it pulls in a little before
      const a = on[i - 1], b = on[i], arrive = i === on.length - 1 ? b.at : Math.max(a.at + 0.5 * (b.at - a.at), b.at - DWELL), f = Math.min(1, (now - a.at) / (arrive - a.at));
      put(a.m + (b.m - a.m) * f, b.m > a.m, f < 1 ? Math.abs(b.m - a.m) / ((arrive - a.at) / 1000) : 0, b, f >= 1);
    }
  }
  return out;
}
