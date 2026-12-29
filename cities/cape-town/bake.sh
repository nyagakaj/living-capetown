#!/bin/sh
# Cape Town's recipe: trace the railway, add the City's measured building heights, then build the city the usual way.
# Run through `npm run bake`, which sets CITY, ROOT, G (downloads) and OUT (tiles).
set -e
: "${ROOT:?run this with: npm run bake}"; cd "$ROOT"
V=$ROOT/.geo/venv-world; mkdir -p "$G/osm" "$G/misc" "$G/overture"
[ -x "$V/bin/python" ] || { uv venv -q --python 3.12 "$V"; uv pip install -q --python "$V/bin/python" -r tools/bake/requirements.txt; }
P=$G/osm/region.osm.pbf
# Geofabrik turns away networks that ask too often, and GitHub's machines share theirs with many others. So a refusal
# is not waited out: the next address in bake.json is tried. An extract that is old or misses part of the city is passed over.
if [ ! -s "$P" ]; then
  for U in $("$V/bin/python" -c "import json; b=json.load(open('cities/$CITY/bake.json')); print(*[b['osm'], *b.get('osmMirrors', [])])"); do
    echo "downloading $U"
    if curl -fsSL --connect-timeout 20 --retry 2 --retry-delay 5 --speed-limit 1000 --speed-time 60 -o "$P.part" "$U" && "$V/bin/python" "cities/$CITY/bake/fresh.py" "$P.part" "cities/$CITY"; then mv "$P.part" "$P"; break; fi
    echo "not usable: $U"; rm -f "$P.part"
  done
  [ -s "$P" ] || { echo 'No map extract could be downloaded. On GitHub, choose "Re-run failed jobs": it gets another machine.'; exit 1; }
fi
"$V/bin/python" "cities/$CITY/bake/rail.py" "$P" "cities/$CITY" "$G/misc"
[ -s "$G/overture/water.parquet" ] || "$V/bin/python" tools/bake/fetch_overture.py "$G/overture"
# Without the City's heights the map still builds: buildings then stand at the heights OpenStreetMap and Overture have, or a guess.
"$V/bin/python" "cities/$CITY/bake/heights.py" "$G/overture" "cities/$CITY" || echo 'HEIGHTS: not added this time'
exec sh tools/bake/world.sh
