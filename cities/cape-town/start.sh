#!/bin/sh
# Fetch the published map if it is new, build the page and serve it on http://localhost:8787
set -e
cd "$(dirname "$0")/../.."; export CITY=cape-town
have() { sed -n 's/.*"v":"\([0-9a-f]*\)".*/\1/p' web/public/city/meta.json 2>/dev/null || true; }
want() { sed -n 's/^CITY_FILE=.*-city-\([0-9a-f]*\)\.tar$/\1/p' cities/cape-town/tiles.env; }
if [ -f cities/cape-town/tiles.env ]; then
  [ "$(have)" = "$(want)" ] || sh tools/get-city.sh
elif [ ! -f web/public/city/meta.json ]; then
  echo 'There is no map yet. On GitHub: Actions, "Build the Cape Town map", Run workflow. When it finishes, run: git pull && sh cities/cape-town/start.sh'
  [ "$1" = --prepare ] && exit 0; exit 1
fi
[ -d node_modules ] || npm ci
npm run build
[ "$1" = --prepare ] && exit 0
exec npm start
