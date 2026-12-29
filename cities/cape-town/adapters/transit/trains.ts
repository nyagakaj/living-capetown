import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineAdapter, localDate, localTime } from '../../../../server/src/core/adapter.ts';
import { inBounds, type Entity } from '../../../../shared/model.ts';
import { placed, suspended, type Rail, type Timetable } from './_timetable.ts';

/**
 * Metrorail's trains, placed on the real track by the clock. Metrorail publishes timetables and no positions, so everything
 * here is `scheduled`: a late or cancelled train does not show. Dates with other times go in timetable.json under
 * "suspensions" or "holidays". The track comes from `npm run bake` (bake/rail.py).
 */
const file = (f: string) => fileURLToPath(new URL('../../' + f, import.meta.url));
const read = <T>(f: string): T => JSON.parse(readFileSync(file(f), 'utf8'));
const clock = (t: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', hour: '2-digit', minute: '2-digit' }).format(t);

export default defineAdapter({
  id: 'trains-cape-town',
  intervalMs: 10e3,
  staleAfterMs: 120e3,
  async poll(ctx) {
    if (!existsSync(file('rail.json'))) throw new Error('cities/cape-town/rail.json is missing: run "npm run bake" to trace the railway');
    // read each time, so an edited timetable shows without a restart
    const tt = read<Timetable>('timetable.json'), now = Date.now(), today = localDate(now);
    ctx.setEntities(placed(tt, read<Rail>('rail.json'), now).filter((p) => inBounds(p.lat, p.lon)).map((p): Entity => ({
      id: `trains-cape-town:${p.id}`, kind: 'commuter', source: 'trains-cape-town', basis: 'scheduled', label: `${p.service.name}, ${(p.train.name ?? '').toLowerCase()}`,
      lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), heading: Math.round(p.heading), speed: +p.speed.toFixed(1), t: now, expires: now + 60e3,
      props: { route: p.service.id, to: p.to, stop: p.next, color: '#' + p.service.color, status: `${p.standing ? 'At' : 'Next listed stop'} ${p.next}, ${clock(p.at)} by the timetable`, url: p.service.source },
    })));
    const notices = tt.suspensions.filter((s) => s.services.some((id) => suspended({ ...tt, suspensions: [s] }, id, today)));
    if (!notices.length && tt.holidays?.includes(today)) notices.push({ services: [], from: today, until: today, title: 'Metrorail runs its public holiday timetable today', detail: 'Those times are not in this map, so no trains are drawn.', url: 'https://nexttrain.co.za/regions/western-cape-public-holidays.html' });
    ctx.setEvents(notices.map((s) => ({
      id: `trains-cape-town:notice-${s.from}`, kind: 'transit-alert' as const, source: 'trains-cape-town', title: s.title, detail: s.detail, t: localTime(s.from)!, start: localTime(s.from), end: localTime(s.until + ' 23:59'),
      severity: 2 as const, basis: 'observed' as const, url: s.url, props: {},
    })));
  },
});
