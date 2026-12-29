"""Is this a whole OpenStreetMap extract, a recent one, and does it hold the city?  fresh.py <file.osm.pbf> <city folder>"""
import sys, os, json, datetime, osmium
f, city = sys.argv[1:3]
if os.path.getsize(f) < 15e6: sys.exit(f'only {os.path.getsize(f)} bytes: not a map of Cape Town')
h = osmium.io.Reader(osmium.io.File(f, 'pbf')).header(); t = h.get('osmosis_replication_timestamp'); b = h.box()
if b.valid():
    xy = [p for a in json.load(open(city + '/areas.geojson', encoding='utf8'))['features'] for p in ([a['geometry']['coordinates']] if a['geometry']['type'] == 'Polygon' else a['geometry']['coordinates']) for p in p[0]]
    x, y = [p[0] for p in xy], [p[1] for p in xy]; l, r = b.bottom_left, b.top_right
    print(f'covers {l.lon:.2f}..{r.lon:.2f} E, {l.lat:.2f}..{r.lat:.2f} N', flush=True)
    if l.lon > min(x) + .01 or r.lon < max(x) - .01 or l.lat > min(y) + .01 or r.lat < max(y) - .01: sys.exit('part of the city lies outside it')
if not t: print('the extract does not say how old it is; using it'); sys.exit()
age = (datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.fromisoformat(t.replace('Z', '+00:00'))).days
print(f'OpenStreetMap as of {t}, {age} days old', flush=True)
if age > 90: sys.exit('too old')
