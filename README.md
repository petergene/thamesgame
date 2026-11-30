# The Port of London · Midsummer 1938

A sailable 3D model of the River Thames and the enclosed docks on Tuesday 21 June 1938, from Gallions Reach up to London Bridge. It was the last full summer before the war: every enclosed dock was complete, and the Blitz was two years away.

Take a steam tug, a coaster or a 500 ft cargo liner up the river. Work the entrance locks of eight dock systems, ask Tower Bridge to lift, and share the river with 28 craft whose masters keep the rule of the road as it stood in 1938.

## Play it

Play online at **https://petergene.github.io/thamesgame/**.

To run locally: the game is plain HTML and JavaScript modules with no build step. Browsers won't load modules from a `file://` page, so serve the folder over HTTP:

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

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
| ? | Help |

On a phone, on-screen buttons replace the keys.

## What is modelled

- **The river and docks:** the real Thames outline, and a hand-placed reconstruction of the 1938 dock layout: warehouses, cranes, about 340 moored vessels, and 12 working entrance locks with gates, sluices, swing bridges and a live cross-section.
- **The tide:** a spring tide of about 21 ft against Trinity High Water. It sets the water over each lock sill and the stream in the river. The docks are impounded at Trinity High Water.
- **Tower Bridge:** stops the road traffic and raises its bascules. London Bridge ends navigation.
- **Time:** the clock runs at 20× real time and vessels move at 3× real speed.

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
| `tools/` | Python scripts that generated `world.json` (shapely, triangle, mapbox_earcut), plus a headless screenshot harness |

## Sources and credits

- River outline: the gap between London borough boundaries, clipped at mean high water (Code for Germany's `london.geojson`).
- The 1938 dock layout is a reconstruction placed from latitude and longitude anchors. Lock dimensions come from the record where it states them; the others are approximate.
- three.js © 2010–2024 Three.js Authors, MIT licence.
- Built by Pete Whinn with Claude (Anthropic), November 2026.
