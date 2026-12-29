"""Give buildings the heights the City of Cape Town measured from the air (LiDAR, 2023).  heights.py <overture folder> <city folder>

The City publishes building outlines with a mean height (BLD_HGHT). Each outline is matched to the Overture building its
centre stands in, and fills `height` there when Overture has none. A page the server will not give is left out and said so."""
import sys, os, json, time, concurrent.futures as cf, numpy as np, requests, shapely, duckdb
O, C = sys.argv[1:3]
URL = os.environ.get('HEIGHTS_URL') or 'https://citymaps.capetown.gov.za/agsext/rest/services/Theme_Based/ODP_SPLIT_12/FeatureServer/11'
DONE, F, STEP, LIMIT = O + '/heights.json', O + '/building.parquet', 2000, 40 * 60
if os.path.exists(DONE): print('HEIGHTS: already in', open(DONE).read()); sys.exit()
S = requests.Session(); S.headers['User-Agent'] = 'living-cape-town map build'; t0 = time.time()
def ask(path, **q):
    for k in range(4):
        try:
            r = S.get(URL + path, params=dict(q, f='json'), timeout=90); r.raise_for_status(); d = r.json()
            if 'error' in d: raise RuntimeError(d['error'].get('message') or d['error'])
            return d
        except Exception as e:
            if k == 3 or time.time() - t0 > LIMIT: raise
            time.sleep(3 * (k + 1))
info = ask(''); oid = info.get('objectIdField') or next(f['name'] for f in info['fields'] if f['type'] == 'esriFieldTypeOID')
stat = ask('/query', where='1=1', outStatistics=json.dumps([dict(statisticType=k, onStatisticField=oid, outStatisticFieldName=n) for k, n in (('min', 'LO'), ('max', 'HI'), ('count', 'N'))]))['features'][0]['attributes']
lo, hi, n = (int(next(v for k, v in stat.items() if k.upper() == x)) for x in ('LO', 'HI', 'N'))
print(f'HEIGHTS: the City lists {n} buildings', flush=True)
def page(a):
    if time.time() - t0 > LIMIT: return None
    try: d = ask('/query', where=f'{oid}>={a} AND {oid}<{a + STEP}', outFields='BLD_HGHT', returnGeometry='true', outSR=4326, geometryPrecision=6)
    except Exception as e: print(f'  no answer for {a}: {str(e)[:120]}', flush=True); return None
    if d.get('exceededTransferLimit'): print(f'  {a}: the server cut the page short', flush=True)
    out = []
    for f in d.get('features', []):
        h, rings = f['attributes'].get('BLD_HGHT'), (f.get('geometry') or {}).get('rings')
        if not rings or not h or not 2 <= float(h) <= 200: continue
        g = max((shapely.Polygon(r) for r in rings if len(r) > 3), key=lambda p: p.area, default=None)
        if g is not None and g.area: c = g.centroid; out.append((c.x, c.y, float(h), g.area))
    return out
with cf.ThreadPoolExecutor(5) as ex: pages = list(ex.map(page, range(lo, hi + 1, STEP)))
missed = sum(p is None for p in pages); got = np.array([r for p in pages if p for r in p])
if not len(got): sys.exit('HEIGHTS: the City server gave no buildings')
con = duckdb.connect(); rows = con.execute(f"select id, wkb, height from '{F}'").fetchall()
tree = shapely.STRtree(shapely.from_wkb([bytes(r[1]) for r in rows]))
pt, b = tree.query(shapely.points(got[:, 0], got[:, 1]), predicate='within')
# several outlines can stand in one building: the mean of their heights, by size
w, s = np.zeros(len(rows)), np.zeros(len(rows)); np.add.at(w, b, got[pt, 3]); np.add.at(s, b, got[pt, 2] * got[pt, 3])
new = [(rows[i][0], round(s[i] / w[i], 1)) for i in np.flatnonzero(w) if rows[i][2] is None]
if new:
    T, N = O + '/heights.csv', O + '/building.new.parquet'
    with open(T, 'w') as f: f.write('id,h\n' + ''.join(f'{i},{h}\n' for i, h in new))
    con.execute(f"copy (select b.* replace (coalesce(b.height, H.h) as height) from '{F}' b left join read_csv('{T}', columns={{'id': 'VARCHAR', 'h': 'DOUBLE'}}, header=true) H on b.id = H.id) to '{N}' (format parquet)")
    assert con.execute(f"select count(*) from '{N}'").fetchone()[0] == len(rows); os.replace(N, F); os.remove(T)
note = f'{len(new)} of {len(rows)} buildings given a measured height, {missed} of {len(pages)} pages missing'
print('HEIGHTS:', note, flush=True)
if not missed: open(DONE, 'w').write(note)
