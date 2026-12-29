import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../../server/src/core/load.ts';
import { AIRLINE, CARRIERS } from '../../../server/src/adapters/air/_privacy.ts';
import { footprint, toEvent, type Alert } from '../adapters/civic/_alerts.ts';
import { placed, type Rail, type Service, type Timetable } from '../adapters/transit/_timetable.ts';

const read = (f: string) => JSON.parse(readFileSync(join(ROOT, 'cities/cape-town', f), 'utf8'));
const tt: Omit<Timetable, 'services'> & { services: (Service & { route: string[] })[]; stations: Record<string, unknown> } = read('timetable.json');
// made-up straight track, a kilometre between stations: enough to check the clockwork, and no claim about the real line
const rail: Rail = { built: 'test', services: Object.fromEntries(tt.services.map((s) => [s.id, { length: (s.route.length - 1) * 1000, stops: Object.fromEntries(s.route.map((n, i) => [n, i * 1000])), line: s.route.map((_, i): [number, number, number] => [-33.92, 18.42 + i / 92.4, i * 1000]) }])) };
const at = (s: string) => Date.parse(s + ':00+02:00'), ids = (s: string) => placed(tt, rail, at(s)).map((p) => p.id.split(':')[0]);
const mins = (h: string) => +h.slice(0, 2) * 60 + +h.slice(3);

describe('the timetable', () => {
  it('keeps every train moving one way along its line, forward in time, with no id used twice', () => {
    const all = tt.services.flatMap((s) => s.trains); expect(new Set(all.map((t) => t.id)).size).toBe(all.length); expect(all.length).toBeGreaterThan(400);
    for (const s of tt.services) for (const t of s.trains) {
      const at = t.stops.map(([n]) => s.route.indexOf(n)), way = Math.sign(at[1] - at[0]); expect(at, t.id).not.toContain(-1);
      t.stops.forEach(([n, h], i) => { expect(tt.stations).toHaveProperty([n]); if (!i) return; expect(Math.sign(at[i] - at[i - 1]), `${t.id} at ${n}`).toBe(way); const d = mins(h) - mins(t.stops[i - 1][1]); expect(d, `${t.id} at ${n}`).toBeGreaterThan(0); expect(d, `${t.id} at ${n}`).toBeLessThanOrEqual(70); });
    }
  });
  it('places a weekday train between its stops', () => {
    const p = placed(tt, rail, at('2027-01-12T08:35')).find((x) => x.id.startsWith('0125-W'))!;
    expect(p.next).toBe('Retreat'); expect(p.heading).toBeCloseTo(90, 0); expect(p.speed).toBeGreaterThan(0);
  });
  it('draws no trains on the summer timetable, on Sundays or on public holidays, and starts again on 11 January', () => {
    for (const d of ['2026-12-29', '2027-01-08', '2027-01-09', '2027-01-17', '2027-04-27']) expect(ids(`${d}T08:35`), d).toEqual([]);
    expect(ids('2027-01-11T08:35').length).toBeGreaterThan(15); expect(ids('2027-01-16T08:35').every((x) => x.endsWith('-S'))).toBe(true);
  });
});

describe('the service alerts', () => {
  const now = Date.parse('2026-12-28T12:00:00Z'), box = 'POLYGON ((18.65 -33.95, 18.66 -33.95, 18.66 -33.94, 18.65 -33.94, 18.65 -33.95))';
  // the shape of a real record, with made-up content
  const a: Alert = { Id: 1, service_area: 'Electricity', title: 'Power outage', description: 'Cable fault. Call 021 555 0100.', area: 'BISHOP LAVIS', location: 'Example Road', publish_date: '2026-12-28T10:00:00.000Z', effective_date: '2026-12-28T10:00:00.000Z', expiry_date: '2026-12-29T22:00:00.000Z', start_timestamp: '2026-12-28T09:30:00.000Z', forecast_end_timestamp: '2026-12-28T16:00:00.000Z', planned: false, status: 'Open', geospatial_footprint: box };
  it('puts a fault at the middle of its area, with the outline', () => {
    const e = toEvent(a, 'alerts-cape-town', now)!;
    expect(e).toMatchObject({ kind: 'power-outage', basis: 'observed', title: 'Electricity: Power outage, Bishop Lavis', place: 'Bishop Lavis', lat: -33.945, lon: 18.655, start: at('2026-12-28T11:30') });
    expect(e.props.polygon).toHaveLength(5); expect((e.props.polygon as number[][])[0]).toEqual([-33.95, 18.65]);
  });
  it('drops what is over, and sorts services into layers', () => {
    for (const status of ['Issue Resolved', 'Closed']) expect(toEvent({ ...a, status }, 'x', now)).toBeUndefined();
    expect(toEvent({ ...a, expiry_date: '2026-12-27T00:00:00.000Z' }, 'x', now)).toBeUndefined();
    const kind = (service_area: string) => toEvent({ ...a, service_area }, 'x', now)!.kind;
    expect(['Water & Sanitation', 'Roads & Stormwater', 'Roads and  Stormwater', 'Refuse'].map(kind)).toEqual(['water-main', 'construction', 'construction', 'public-works']);
    expect(toEvent({ ...a, planned: true }, 'x', now)!.basis).toBe('scheduled');
  });
  it('lists a fault with no shape, or one as wide as the city, without pinning it to a spot', () => {
    for (const geospatial_footprint of [null, '', 'POLYGON EMPTY', 'POLYGON ((18.3 -34.3, 19 -34.3, 19 -33.5, 18.3 -33.5, 18.3 -34.3))']) { const e = toEvent({ ...a, geospatial_footprint }, 'x', now)!; expect(e.lat).toBeUndefined(); expect(e.props.polygon).toBeUndefined(); }
  });
  it('takes the largest part of a multipolygon and ignores holes', () => {
    const f = footprint('MULTIPOLYGON (((18.4 -33.9, 18.401 -33.9, 18.401 -33.899, 18.4 -33.9)), ((18.5 -33.9, 18.52 -33.9, 18.52 -33.88, 18.5 -33.88, 18.5 -33.9), (18.505 -33.895, 18.51 -33.895, 18.51 -33.89, 18.505 -33.895)))')!;
    expect(f.lat).toBeCloseTo(-33.89, 5); expect(f.lon).toBeCloseTo(18.51, 5);
  });
});

it('shows the airlines that fly to Cape Town when a source lacks owner data', () => {
  for (const c of ['SAA317', 'SFR123', 'LNK901', 'BAW59']) expect(CARRIERS.has(AIRLINE.exec(c)![1]), c).toBe(true);
});

it('names every suburb once and leaves the farms and the mountain dark', () => {
  const names = read('areas.geojson').features.map((f: any) => f.properties.name) as string[], dense = read('bake.json').dense as string[];
  expect(new Set(names).size).toBe(names.length); for (const n of ['Khayelitsha', 'Langa', 'Mitchells Plain', "Simon's Town", 'Durbanville', 'Strand']) expect(names).toContain(n);
  expect(dense.every((n) => names.includes(n))).toBe(true); expect(dense).not.toContain('Table Mountain');
});
