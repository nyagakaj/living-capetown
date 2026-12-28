import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../../../server/src/core/load.ts';
import { AIRLINE, CARRIERS } from '../../../server/src/adapters/air/_privacy.ts';
import { placed, runs, type Rail, type Timetable } from '../adapters/transit/_timetable.ts';

const tt: Timetable & { stations: Record<string, unknown> } = JSON.parse(readFileSync(join(ROOT, 'cities/nairobi/timetable.json'), 'utf8'));
// made-up straight track, a kilometre between stations: enough to check the clockwork, and no claim about the real line
const rail: Rail = { built: 'test', services: Object.fromEntries(tt.services.map((s) => {
  const names = [...new Set([...s.trains].sort((a, b) => b.stops.length - a.stops.length).flatMap((t) => t.stops.map((x) => x[0])))], L = (names.length - 1) * 1000;
  return [s.id, { length: L, stops: Object.fromEntries(names.map((n, i) => [n, i * 1000])), line: names.map((_, i): [number, number, number] => [-1.3, 36.82 + i / 111.29, i * 1000]) }];
})) };
const at = (s: string) => Date.parse(s + ':00+03:00'), ids = (s: string) => placed(tt, rail, at(s)).map((p) => p.id.split(':')[0]).sort();
const svc = (id: string) => tt.services.find((s) => s.id === id)!;

describe('the timetable', () => {
  it('names only known stations, in time order, with no id used twice', () => {
    const all = tt.services.flatMap((s) => s.trains); expect(new Set(all.map((t) => t.id)).size).toBe(all.length);
    for (const t of all) { expect(t.stops.length).toBeGreaterThan(1); let wraps = 0; t.stops.forEach(([n, h], i) => { expect(tt.stations, n).toHaveProperty(n); expect(h).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/); if (i && h < t.stops[i - 1][1]) wraps++; }); expect(wraps, t.id).toBeLessThan(2); }
  });
  it('places a commuter train between its stops on an ordinary day', () => {
    const p = placed(tt, rail, at('2027-01-12T11:14')).find((x) => x.id.startsWith('EV-out-4'))!;
    expect(p.next).toBe('Donholm'); expect(p.lon).toBeGreaterThan(36.82 + 1 / 111.29); expect(p.lon).toBeLessThan(36.82 + 2 / 111.29); expect(p.heading).toBeCloseTo(90, 0); expect(p.speed).toBeGreaterThan(0);
  });
  it('stops commuter trains during the festive suspension, first and last day included, and keeps the link trains', () => {
    for (const d of ['2026-12-21', '2027-01-04']) { expect(ids(`${d}T11:14`).filter((x) => x.startsWith('EV'))).toEqual([]); expect(ids(`${d}T13:20`)).toContain('SY-out-3'); }
    expect(runs(tt, svc('NCR-SYO'), svc('NCR-SYO').trains[2], '2026-12-28')!.at(-1)![0]).toBe('Nairobi Terminus');
    expect(ids('2027-01-05T11:14')).toContain('EV-out-4'); expect(ids('2026-12-20T11:14')).toContain('EV-out-4');
  });
  it('runs the night express past midnight', () => { expect(ids('2026-12-29T01:00')).toEqual(['MX-in-3', 'MX-out-3']); });
  it('runs the festive extra only in season and the Suswa train only from Friday to Sunday', () => {
    expect(ids('2026-12-28T10:00')).toContain('MX-out-x'); expect(ids('2027-01-05T10:00')).not.toContain('MX-out-x');
    expect(ids('2027-01-08T10:00')).toContain('SU-out-1'); expect(ids('2027-01-11T10:00')).not.toContain('SU-out-1');
  });
  it('holds the Limuru service back until its times are confirmed', () => { expect(ids('2027-01-12T18:00').filter((x) => x.startsWith('LM'))).toEqual([]); });
});

it('shows the airlines that fly to Nairobi when a source lacks owner data', () => {
  for (const c of ['KQA112', 'JMA8654', 'ETH855', 'RWD452']) expect(CARRIERS.has(AIRLINE.exec(c)![1]), c).toBe(true);
});

describe('the county', () => {
  const read = (f: string) => JSON.parse(readFileSync(join(ROOT, 'cities/nairobi', f), 'utf8')), areas = read('areas.geojson').features as any[], city = read('city.json');
  const points = areas.flatMap((a) => (a.geometry.coordinates.flat(Infinity) as number[]).reduce((o: number[][], v, i) => { if (i % 2) o.at(-1)!.push(v); else o.push([v]); return o; }, []));
  it('has all 17 constituencies, each once, inside the map', () => {
    const names = areas.map((a) => a.properties.name).filter((n: string) => n.endsWith(' constituency')).map((n: string) => n.replace(' constituency', ''));
    expect(names).toEqual(['Dagoretti North', 'Dagoretti South', 'Embakasi Central', 'Embakasi East', 'Embakasi North', 'Embakasi South', 'Embakasi West', 'Kamukunji', 'Kasarani', 'Kibra', 'Langata', 'Makadara', 'Mathare', 'Roysambu', 'Ruaraka', 'Starehe', 'Westlands']);
    const b = city.bounds; expect(points.filter(([lon, lat]) => lon < b.west || lon > b.east || lat < b.south || lat > b.north)).toEqual([]);
  });
  it('lights the towns and leaves the national park dark', () => { expect(read('bake.json').dense).toHaveLength(17); expect(read('bake.json').dense).not.toContain('Nairobi National Park'); });
});
