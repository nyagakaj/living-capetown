#!/bin/sh
# Nairobi's recipe: trace the railway from the OpenStreetMap extract, then build the city the usual way.
# Run through `npm run bake`, which sets CITY, ROOT, G (downloads) and OUT (tiles).
set -e
: "${ROOT:?run this with: npm run bake}"; cd "$ROOT"
V=$ROOT/.geo/venv-world; mkdir -p "$G/osm" "$G/misc"
[ -x "$V/bin/python" ] || { uv venv -q --python 3.12 "$V"; uv pip install -q --python "$V/bin/python" -r tools/bake/requirements.txt; }
OSM=$("$V/bin/python" -c "import json; print(json.load(open('cities/$CITY/bake.json'))['osm'])")
P=$G/osm/region.osm.pbf; [ -s "$P" ] || { echo "downloading $OSM"; curl -fSL --retry 3 -o "$P.part" "$OSM"; mv "$P.part" "$P"; }
"$V/bin/python" "cities/$CITY/bake/rail.py" "$P" "cities/$CITY" "$G/misc"
exec sh tools/bake/world.sh
