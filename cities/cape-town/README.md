# Living Cape Town

The whole City of Cape Town, from Atlantis to Cape Point and Gordon's Bay, on [Living Boston's](https://github.com/RealMithrandir/living-boston) engine.

| What you see | Where it comes from | Live? |
|---|---|---|
| Aircraft | adsb.fi, adsb.lol | Yes |
| Ships | the engine's own AIS feed | Yes, where volunteers' receivers reach |
| Weather | Open-Meteo | Yes |
| Power and water faults, roadworks | the City's service alerts | Yes, as the City logs them |
| Metrorail trains | published timetables, on the real track | No: placed by the clock |

## Build the map, once

1. On GitHub, open the **Actions** tab of this repository and enable workflows if asked.
2. Choose **Build the Cape Town map**, then **Run workflow**.

It publishes the map as a release and records it in this folder. The run's summary page lists any railway station it could not find and says how many buildings got a height measured by the City. The action allows up to four hours.

If it stops because no map extract could be downloaded, choose **Re-run failed jobs**: it gets another machine.

## See it

- **In the browser:** on GitHub, **Code → Codespaces → Create codespace on main**. In its terminal, run `sh cities/cape-town/start.sh`, then open port 8787 when offered.
- **On your computer:** with Node 22.12 or newer, run `sh cities/cape-town/start.sh` and open http://localhost:8787. On Windows, use WSL.

After a new map build, run `git pull` first.

## Keep the trains right

Edit `timetable.json`. A running server rereads it.

- **Until 10 January 2027** Metrorail runs a summer timetable that is not here, so no trains are drawn. They start on Monday 11 January.
- **Public holidays** are listed under `holidays`, and no trains are drawn on them. Add 2028's when they are announced.
- **Service stopped or changed for a while:** add an entry under `suspensions`.
- **Saturday times** for some lines come from sheets dated 2024 and 2025, the newest Next Train lists.

## Before making it public

- adsb.fi, the first aircraft source, is for personal and non-commercial use. Set `AIRCRAFT_PROVIDER=adsb.lol`, or ask adsb.fi for permission.
- Metrorail and Next Train state no licence for the timetable. Ask first.
- Read the City's open data terms for the suburbs, building heights and service alerts, and keep the credit to the City.
- Keep the OpenStreetMap credit and the "Part of Living World" line.
- Hosting: [docs/DEPLOY.md](../../docs/DEPLOY.md).
