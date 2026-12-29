import { defineAdapter } from '../../../../server/src/core/adapter.ts';
import type { CityEvent } from '../../../../shared/model.ts';
import { toEvent, type Alert } from './_alerts.ts';

/** The City of Cape Town's own service alerts: faults as they are logged, and planned work. No key is needed. */
const feed = (id: string, path: string, minutes: number) => defineAdapter({
  id,
  intervalMs: minutes * 60e3,
  async poll(ctx) {
    const d = await ctx.json<Alert[]>(`https://service-alerts.cct-datascience.xyz/v1.3/service-alerts/current/${path}`), now = Date.now();
    if (!Array.isArray(d)) throw new Error('the service alerts feed did not answer with a list');
    ctx.setEvents(d.map((a) => toEvent(a, id, now)).filter((e): e is CityEvent => !!e));
  },
});
export default [feed('alerts-cape-town', 'unplanned', 5), feed('planned-cape-town', 'planned', 30)];
