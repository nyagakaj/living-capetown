"""Real track for the timetable: OpenStreetMap extract + timetable.json -> rail.json and a small GTFS of the lines.

  rail.json             each service's path along the rails, and how far along it every station stands (the trains feed reads it)
  misc/gtfs_rail.zip    the same lines as GTFS shapes, which tools/bake/shapes.py draws on the map

usage: rail.py <region.osm.pbf> <city folder> <misc folder>"""
import sys, json, re, math, heapq, collections, zipfile, datetime, osmium
pbf, city, misc = sys.argv[1:4]
NET = 'cape'
T = json.load(open(city + '/timetable.json', encoding='utf8'))
B = json.load(open(city + '/city.json', encoding='utf8'))['bounds']
def dist(a, b):
    k = math.pi / 180; x = (b[1] - a[1]) * k * math.cos((a[0] + b[0]) / 2 * k); y = (b[0] - a[0]) * k
    return math.hypot(x, y) * 6371008.8

# the extract holds the whole country, and Durban has a Claremont too: only what lies within 40 km or so of the city counts
PAD = .4
here = lambda la, lo: B['south'] - PAD < la < B['north'] + PAD and B['west'] - PAD < lo < B['east'] + PAD
pos, ways, stops = {}, [], []
class H(osmium.SimpleHandler):
    def node(self, n):
        t = n.tags
        if 'name' in t and n.location.valid() and here(n.location.lat, n.location.lon) and (t.get('railway') in ('station', 'halt', 'stop') or t.get('train') == 'yes'): self.stop(t, (n.location.lat, n.location.lon))
    def way(self, w):
        t = w.tags; k = t.get('railway')
        pts = [(n.ref, n.location.lat, n.location.lon) for n in w.nodes if n.location.valid()]
        if not pts or not here(pts[0][1], pts[0][2]): return
        if k in ('rail', 'narrow_gauge') and len(pts) > 1:
            ways.append((NET, 3 if t.get('service') else 1, [p[0] for p in pts]))
            for r, la, lo in pts: pos[r] = (la, lo)
        elif 'name' in t and pts and (k == 'station' or t.get('train') == 'yes' or t.get('building') == 'train_station'):
            self.stop(t, (sum(p[1] for p in pts) / len(pts), sum(p[2] for p in pts) / len(pts)))
    def stop(self, t, at): stops.append((t.get('name'), t.get('name:en', ''), at, t.get('railway') == 'station'))
H().apply_file(pbf, locations=True)
print('rail ways', len(ways), 'named stations', len(stops), flush=True)

def graph(net):
    """The railway as a graph: the largest connected piece of it."""
    A = collections.defaultdict(list)
    for w, c, ns in ways:
        if w and w != net: continue
        c = c if w else c * 2
        for a, b in zip(ns, ns[1:]):
            d = dist(pos[a], pos[b]); A[a].append((b, d * c, d)); A[b].append((a, d * c, d))
    # only the largest connected piece: sidings and museum track cannot be reached
    seen, best = set(), set()
    for s in A:
        if s in seen: continue
        q, comp = [s], {s}
        while q:
            for m, _, _ in A[q.pop()]:
                if m not in comp: comp.add(m); q.append(m)
        seen |= comp
        if len(comp) > len(best): best = comp
    return {n: A[n] for n in best}
G = {n: graph(n) for n in (NET,)}
print({k: len(v) for k, v in G.items()}, 'track nodes', flush=True)

def near(net, at):
    n = min(G[net], key=lambda n: dist(pos[n], at), default=None)
    return (n, dist(pos[n], at)) if n is not None else (None, 1e9)
where = {}
def locate(name, net):
    if (name, net) in where: return where[name, net]
    s = T['stations'][name]; got = None
    for rx in s['match']:
        c = [(near(net, at)[1] + (0 if st else 150) + (dist(at, s['near']) if 'near' in s else 0), at) for n, en, at, st in stops if re.search(rx, n, re.I) or re.search(rx, en, re.I)]
        c = [x for x in c if x[0] < (3000 if 'near' in s else 1200)]
        if c: got = min(c)[1]; break
    n, d = near(net, got) if got else (None, 1e9)
    where[name, net] = n if d < 1200 else None
    if where[name, net] is None: print(f'  not found on the {net} track: {name}', flush=True)
    return where[name, net]

def path(net, a, b):
    D, P, q = {a: 0}, {}, [(0, a)]
    while q:
        d, n = heapq.heappop(q)
        if n == b: break
        if d > D[n]: continue
        for m, c, _ in G[net][n]:
            if d + c < D.get(m, 1e18): D[m] = d + c; P[m] = n; heapq.heappush(q, (d + c, m))
    if b not in D: return None
    r = [b]
    while r[-1] != a: r.append(P[r[-1]])
    return r[::-1]

out, shapes = {}, {}
for s in T['services']:
    names = s['route']  # in order out of Cape Town, so a train by way of Monte Vista is not drawn through Goodwood
    got = [(n, locate(n, s['net'])) for n in names]; got = [x for x in got if x[1] is not None]
    if len(got) < 2: print('no line for', s['name'], flush=True); continue
    line, at, L = [pos[got[0][1]]], {got[0][0]: 0.0}, 0.0
    for (_, a), (n, b) in zip(got, got[1:]):
        p = path(s['net'], a, b)
        if not p: print('  no track between stations before', n, 'on', s['name'], flush=True); break
        for r in p[1:]: L += dist(line[-1], pos[r]); line.append(pos[r])
        at[n] = L
    if len(at) < 2: continue
    # thin to a point every 15 m or so in town and every kilometre far outside it, keeping true distances
    pts, run, last = [[round(line[0][0], 6), round(line[0][1], 6), 0]], 0.0, 0.0
    for a, b in zip(line, line[1:]):
        run += dist(a, b)
        if run - last >= (15 if B['south'] - .1 < b[0] < B['north'] + .1 and B['west'] - .1 < b[1] < B['east'] + .1 else 1000) or b is line[-1]: pts.append([round(b[0], 6), round(b[1], 6), round(run)]); last = run
    out[s['id']] = dict(length=round(L), stops={k: round(v) for k, v in at.items()}, line=pts); shapes[s['id']] = pts
    print(f"  {s['name']}: {L / 1000:.1f} km, {len(at)} of {len(names)} stations", flush=True)
json.dump(dict(built=datetime.date.today().isoformat(), source='OpenStreetMap contributors, ODbL', services=out), open(city + '/rail.json', 'w'), separators=(',', ':'))
q = lambda v: '"' + str(v).replace('"', '""') + '"'
with zipfile.ZipFile(misc + '/gtfs_rail.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('routes.txt', 'route_id,route_short_name,route_long_name,route_type,route_color\n' + ''.join(f"{s['id']},{s['id']},{q(s['name'])},2,{s['color']}\n" for s in T['services'] if s['id'] in out and not s.get('hold')))
    z.writestr('trips.txt', 'route_id,service_id,trip_id,direction_id,shape_id\n' + ''.join(f'{i},x,{i},0,{i}\n' for i in out))
    z.writestr('shapes.txt', 'shape_id,shape_pt_lat,shape_pt_lon,shape_pt_sequence\n' + ''.join(f'{i},{a},{b},{k}\n' for i, p in shapes.items() for k, (a, b, _) in enumerate(p)))
if not out: sys.exit('no line could be traced: is this extract the right one?')
