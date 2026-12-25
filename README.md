# Name Port Arthur & Groves Streets

What percent of the road network can you name from memory?

**Play:** [Port Arthur](https://geragarza.github.io/port-arthur-street-names/?city=port-arthur) · [Groves](https://geragarza.github.io/port-arthur-street-names/?city=groves)

A Southeast Texas version of [Name SF Streets](https://carvin.github.io/sf-street-names/), designed and made by Chris Arvin. Street data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL).

- No build step: serve the folder with `python3 -m http.server`.
- Tests: `node --test tools/match.test.js`
- Refresh street data: `python tools/build_data.py` (needs `shapely`)
