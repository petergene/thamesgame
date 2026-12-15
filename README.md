# The Port of London · Midsummer 1938

A sailable 3D model of the River Thames and the enclosed docks on Tuesday 21 June 1938, from Gallions Reach up to London Bridge. It was the last full summer before the war: every enclosed dock was complete, and the Blitz was two years away.

Take a steam tug, a coaster or a 500 ft cargo liner up the river. Work the entrance locks of eight dock systems, ask Tower Bridge to lift, and share the river with 28 craft whose masters keep the rule of the road as it stood in 1938.

## Play it

[Play the live game](https://thamesgame-production.up.railway.app/) or use the [GitHub Pages fallback](https://petergene.github.io/thamesgame/). Each site has its own browser storage.

### Publish

On a clean main branch with the intended changes committed, use Node 24+.

```sh
node tools/live.mjs push
```

This pushes the exact commit to petergene/thamesgame and asks the hosted publisher to fetch public main immediately. The publisher checks for missed pushes every minute. Only index.html, world.json and the JavaScript modules in js/ are released. No local game server is needed.

For browser verification, install playwright-core in your tooling environment and set PLAYWRIGHT_CORE to the absolute path of its index.mjs if outside Node’s module search path. Chrome must be installed. Run `node tools/live.mjs measure` **instead of** push for an instrumented push, or `node tools/live.mjs check` to check the already-published HEAD. Measure opens an isolated Chrome tab on the old release, times the actual push and waits for the new revision, checks the stylesheet and Cast off label, casts off and opens the chart. Both clocks use the same monotonic timer. The second starts when Git exits successfully.

Keep the vessel picker open for automatic updates. CSS and supported plain button labels update in place. Other changes reload the picker or offer a reload during a voyage. To undo a bad release, revert the offending commit on main and publish again. A release that fails to load into the running publisher leaves the previous version active.

### Publisher maintenance

One Railway replica runs publisher/Dockerfile with the publisher directory as build context on port 8080. Redeploy that service only for publisher code changes. It reads a fixed public Git ref without credentials. POST /refresh accepts no deployment inputs and coalesces requests. GET /version reports the active commit. Runtime snapshots are in memory. A restart fetches main again. Keep Pages enabled for independent recovery.

Run `node --test publisher/server.test.mjs` for publisher checks.

## Controls

| Key | Action |
|---|---|
| W / S (or ↑ / ↓) | Ring the engine-room telegraph up / down |
| A / D | Put the helm over to port / starboard |
| Space | Ring Stop |
| E | Hail a lock, a swing bridge or Tower Bridge |
| H | Sound the whistle (also hails) |
| M | Chart (stays live; click a lock or a reach to make passage there) |
| L | Logbook |
| C | Change view (drag to look, wheel to zoom) |
| K | Tracks and planned courses |
| T (hold) | Hasten time ×12: clock, tide, locks and vessels |
| R | Toggle real-time mode (1× clock, 1× ship speed) vs. normal (20× clock, 3× ship speed) |
| ? | Help |

On a phone, on-screen buttons replace the keys.

## What is modelled

- **The river and docks:** the real Thames outline, and a hand-placed reconstruction of the 1938 dock layout: warehouses, cranes, about 340 moored vessels, and 12 working entrance locks with gates, sluices, swing bridges and a live cross-section.
- **The tide:** a spring tide of about 21 ft against Trinity High Water. It sets the water over each lock sill and the stream in the river. The docks are impounded at Trinity High Water.
- **Tower Bridge:** stops the road traffic and raises its bascules. London Bridge ends navigation.
- **Time:** by default the clock runs at 20× real time and vessels move at 3× real speed; press **R** (or click **Real-time**) for true 1× real-time pacing (1× clock and 1× ship speed), or hold **T** to hasten ×12.

### The rule of the road (`js/captains.js`)

Every river craft is navigated under the *Regulations for Preventing Collisions at Sea* (Order in Council of 13 October 1910). They stayed in force until the 1948 Regulations took effect on 1 January 1954.

- Each master has a voyage: to a dock entrance, a wharf, a collier jetty, out to sea, or across the river on the Woolwich ferry.
- Steamers keep to the starboard side of the fairway (Art. 25).
- Every half second, each master looks 54 seconds ahead at every craft within a kilometre and classifies any close encounter:
  - overtaking (Art. 24)
  - steam and sail (Art. 20)
  - sailing barges, decided by the wind (Art. 17)
  - meeting end-on (Art. 18)
  - crossing (Arts. 19 and 22)
- The give-way vessel alters course, slows, stops or goes astern (Art. 23). The stand-on vessel holds her course and speed, and acts only if she must (Art. 21).
- Ferries and vessels leaving a berth wait for a clear river (Art. 29).
- Steamers sound the Art. 28 whistle signals.
- Labels over each craft show her destination and her master's decision. A dotted line marks her planned course; amber marks a manoeuvre to keep clear.
- If you hit another vessel, the collision is resolved as an impulse between the two hulls by displacement, and the struck vessel goes astern and stops.

## Files

| Path | What it is |
|---|---|
| `index.html` | Page, interface markup and styles |
| `world.json` | Generated world: river outline, docks, locks, buildings, moored ships, centreline |
| `js/main.js` | Start-up, rendering, input, main loop |
| `js/sim.js` | Your vessel, the tide, locks and bridges |
| `js/captains.js` | River traffic under the 1910 Regulations |
| `js/ui.js` | HUD, chart, minimap, labels, lock panel |
| `js/world.js`, `js/landmarks.js`, `js/ships.js` | Building the scene, landmarks and vessels |
| `js/tracks.js`, `js/particles.js`, `js/audio.js` | Plotted tracks, smoke and spray, sound |
| `js/three.module.min.js`, `js/BufferGeometryUtils.js` | three.js r169 (MIT licence) |
| `tools/` | Python scripts that generated `world.json` (see `tools/requirements.txt`), plus a headless screenshot harness |

## Tools

Install the Python dependencies into a virtual environment:

```sh
python3 -m venv .venv
.venv/bin/pip install -r tools/requirements.txt
```

### Rebuilding `world.json`

The world-generation pipeline runs in four stages (scripts resolve paths relative to `tools/` and can be run from any directory):

1. `python3 tools/river.py <london.geojson>` — extracts the Thames water polygon to `tools/dl/water_raw.json`
2. `python3 tools/centerline.py` — computes the fairway centreline to `tools/dl/centerline.json`
3. `python3 tools/build_geom.py` — combines the river outline with `tools/world_def.py` into `tools/dl/geom.pkl`
4. `python3 tools/build_world.py` — triangulates meshes, places buildings and moored vessels, and writes `world.json`

Because `tools/dl/water_raw.json` and `tools/dl/centerline.json` are already included, edits to `tools/world_def.py` or `tools/build_world.py` only need steps 3 and 4.

### Headless screenshots (`tools/shot.py`)

With the local server running (`python3 -m http.server 8000`), run Playwright steps passed as JSON:

```sh
python3 tools/shot.py '[["gone","#loading"],["wait",1000],["shot","shot.png"]]'
```

Supported environment variables:

- `PORT` — local server port (default `8000`)
- `URL` — full page URL override (default `http://127.0.0.1:<PORT>/index.html`)
- `CHROME_PATH` — path to Chrome/Chromium executable (auto-detects Google Chrome on macOS/Linux, or falls back to Playwright's bundled Chromium)
- `MOBILE` — set to any non-empty value for a mobile touch viewport (`390×844`)

## Sources and credits

- River outline: the gap between London borough boundaries, clipped at mean high water (Code for Germany's `london.geojson`).
- The 1938 dock layout is a reconstruction placed from latitude and longitude anchors. Lock dimensions come from the record where it states them; the others are approximate.
- three.js © 2010–2024 Three.js Authors, MIT licence.
- Built by Pete Whinn with Claude (Anthropic), November 2026.
