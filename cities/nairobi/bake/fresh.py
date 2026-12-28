"""Is this a whole OpenStreetMap extract, and a recent one?  fresh.py <file.osm.pbf>"""
import sys, os, datetime, osmium
f = sys.argv[1]
if os.path.getsize(f) < 50e6: sys.exit(f'only {os.path.getsize(f)} bytes: not the map of Kenya')
t = osmium.io.Reader(osmium.io.File(f, 'pbf')).header().get('osmosis_replication_timestamp')
if not t: print('the extract does not say how old it is; using it'); sys.exit()
age = (datetime.datetime.now(datetime.timezone.utc) - datetime.datetime.fromisoformat(t.replace('Z', '+00:00'))).days
print(f'OpenStreetMap as of {t}, {age} days old', flush=True)
if age > 90: sys.exit('too old')
