import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineAdapter, localDate, localTime } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { placed, suspended, type Rail, type Timetable } from './_timetable.ts';

/**
 * Commuter trains, SGR link trains and the Madaraka Express, placed on the real track by the clock. Kenya Railways publishes
 * timetables and no positions, so everything here is `scheduled`: a late or cancelled train does not show. Notices that
 * stop a service go in timetable.json under "suspensions". The track comes from `npm run bake` (bake/rail.py).
 */
const file = (f: string) => fileURLToPath(new URL('../../' + f, import.meta.url));
const read = <T>(f: string): T => JSON.parse(readFileSync(file(f), 'utf8'));
const clock = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' }).format(t);

export default defineAdapter({
  id: 'trains-nairobi',
  intervalMs: 10e3,
  staleAfterMs: 120e3,
  async poll(ctx) {
    if (!existsSync(file('rail.json'))) throw new Error('cities/nairobi/rail.json is missing: run "npm run bake" to trace the railway');
    // read each time, so an edited timetable shows without a restart
    const tt = read<Timetable>('timetable.json'), now = Date.now(), today = localDate(now);
    ctx.setEntities(placed(tt, read<Rail>('rail.json'), now).filter((p) => inBounds(p.lat, p.lon)).map((p): Entity => ({
      id: `trains-nairobi:${p.id}`, kind: 'commuter', source: 'trains-nairobi', basis: 'scheduled', label: p.train.name ? `${p.service.name}, ${p.train.name.toLowerCase()}` : p.service.name,
      lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), heading: Math.round(p.heading), speed: +p.speed.toFixed(1), t: now, expires: now + 60e3,
      props: { route: p.service.id, to: p.to, stop: p.next, color: '#' + p.service.color, status: `${p.standing ? 'At' : 'Next'} ${p.next}, ${clock(p.at)} by the timetable`, url: p.service.source },
    })));
    ctx.setEvents(tt.suspensions.filter((s) => s.services.some((id) => suspended({ ...tt, suspensions: [s] }, id, today))).map((s) => ({
      id: `trains-nairobi:notice-${s.from}`, kind: 'transit-alert' as const, source: 'trains-nairobi', title: s.title, detail: s.detail, t: localTime(s.from)!, start: localTime(s.from), end: localTime(s.until + ' 23:59'),
      severity: 2 as const, basis: 'observed' as const, url: s.url, props: {},
    })));
  },
});
