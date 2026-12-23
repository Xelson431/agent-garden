# Maps

A map is a background image plus a small JSON manifest saying where agents stand, rest and what floats in the air. Builtin maps live in `maps/<id>/map.json`; mod maps live in `mods/<name>/mod.json` under `maps[]`.

## Manifest schema

```jsonc
{
  "schema": 1,
  "id": "garden-square",                 // [a-z0-9-_], unique
  "name": "Dewdrop Square",
  "tagline": "A teeming morning village square that fills the frame.",
  "description": "A clock-tower town hall, a glowing forge, a glasshouse library…",
  "mood": "Morning",                      // pill label in gallery cards
  "palette": { "accent": "#f6b24a", "sky": "#79b9d6" },
  "background": "/assets/maps/garden-square.webp",  // builtin file is 3840×2160; mod maps use relative file names
  "preview": "/assets/maps/thumb/garden-square.jpg", // optional 640×360 thumbnail
  "width": 1920,                          // logical world size (all positions below are normalized to it)
  "height": 1080,
  "stations": [
    { "id": "kiosk-1", "kind": "kiosk", "label": "Notice-Board Kiosk", "at": [0.435, 0.49] },
    { "id": "court-1", "kind": "court", "label": "Town Hall Steps", "at": [0.525, 0.505] },
    { "id": "workshop-1", "kind": "workshop", "label": "Blacksmith Forge", "at": [0.25, 0.465] }
  ],
  "rest": [[0.31, 0.49], [0.325, 0.605], [0.44, 0.615]],
  "light": [0.07, 0.06],                 // optional: sun/moon position [x, y] normalized → cast shadows fall away from it
  "nav": {
    "walk": [ [[0.17, 0.455], [0.30, 0.435], …] ],       // optional: open-ground polygons where agents may walk
    "block": [ [[0.49, 0.0], [0.585, 0.0], …] ]           // optional: obstacle polygons carved out of the walkable area
  },
  "water": {                              // optional: animated ripple overlay
    "flow": [-0.35, 0.94],                // dominant flow direction (normalized x/y)
    "areas": [ [[0.665, 0.635], [0.72, 0.62], …] ]  // normalized water polygons the ripple layers are masked to
  },
  "ambient": [
    { "type": "petals", "count": 10, "color": "#ffd3e0" },
    { "type": "fireflies", "count": 5, "color": "#ffe9a8" }
  ],
  "credits": "Background paintings generated with Seedream 5.5 via kie.ai, upscaled to 4K, and paired with hand-tuned station, obstacle, water and navigation data."
}
```

Builtin manifests keep the **1920×1080 logical world** for positions while their background asset is exported at **3840×2160** (`assets/maps/<id>.webp`, ≤~1.9 MB adaptive-quality WebP) so zooming stays crisp; `preview` is a 640×360 JPG. `background` must be a raster image (`.png/.jpg/.jpeg/.webp/.gif/.avif`); mod map backgrounds are also checked with `realpath` so they cannot escape the mod folder. Each builtin map has **10–12 stations** and several stations can share a kind (e.g. two `workshop`s or three `atelier`s). Mod maps can use any image size (PNG dimensions are read from the header; other raster formats use `width`/`height` or default to 1920×1080).

### Stations and role routing

Routing is adaptive:

- A **root session that has delegated** (children > 0) or has a kiosk role (`keeper`, `staysAtKiosk`) stays at the `kiosk` as the dispatcher.
- A **solo root session** (no children — stock OpenCode `build`, Claude Code `claude`, Codex `codex`) and every **child** walks to the first station whose `kind` appears in its role's preference list; if none exists, the `kiosk`.
- When a map has **several stations of the same kind**, `pickStation(map, session, usage?)` in `src/shared/roles.ts` picks the one with the lowest recent usage, spreading agents across duplicate buildings instead of crowding the first.
- Several agents can share a station — slot 0 stands on the anchor, extras take the nearest free slot on an offset grid at least 54 px from occupied spots, so agents never stack.

### Walkable navigation (`nav.walk`)

`nav.walk` is a list of normalized polygons (plazas, paths, bridges, porches). At map load the renderer rasterizes them onto a 96×54 grid (`src/web/game/nav.ts`) and routes actors with A* (diagonal moves avoid corner-cutting) followed by line-of-sight smoothing. Polygons should stay a cell (~20 px) inside water, walls and roofs; maps without `nav` stay fully walkable (straight-line walking). When a target is unreachable, `findPath` returns no route (`[]`) and the actor stays put — it never cuts a straight line across blocked cells or roofs.

### Obstacles (`nav.block`)

`nav.block` is a list of normalized obstacle polygons (buildings, roofs, fountains, trees, water) carved out of the walkable cells after `nav.walk` is applied. There are **no implicit anchor carve-outs**: every station and rest anchor must itself sit inside `nav.walk`, outside `nav.block` and connect to the kiosk through walkable cells. All nine builtin maps are tuned that way and checked by `tests/mapsNav.test.ts` (each anchor on walkable art, outside obstacles, reachable from the kiosk, and every smoothed route segment walkable). For your own map, nudge anchors that fall outside `nav.walk` or inside an obstacle. Maps without `nav.block` simply have no carved obstacles; malformed entries (fewer than 3 points) are dropped.

### Water (`water`)

`water` adds a subtle animated ripple overlay: `areas` are normalized polygons traced over painted water (rivers, ponds, lagoons, streams) and `flow` is the dominant drift direction `[x, y]`. The renderer draws two masked `TilingSprite` ripple layers (screen blend) drifting along `flow` — `flow` defaults to `[0.3, 0.2]` if omitted. Maps without `water` skip the overlay; it is purely visual and does not affect walkability (keep water out of `nav.walk` or cover it with `nav.block`).

### Light (`light`)

`light` is the normalized position of the sun or moon on the painting. Each actor's soft cast shadow is oriented away from that point and fades while the actor hops. Maps without `light` simply skip cast shadows.

| Role | Label | Preferred station kinds (in order) |
| --- | --- | --- |
| `keeper` | Keeper | (root sessions always: `kiosk`) |
| `artisan` | Artisan | `workshop`, `garden` |
| `scout` | Scout | `library`, `observatory`, `watch` |
| `painter` | Painter | `atelier`, `press` |
| `inspector` | Inspector | `court`, `observatory`, `library`, `kiosk` |
| `warden` | Warden | `watch`, `court` |
| `gardener` | Gardener | `garden`, `workshop` |
| `scribe` | Scribe | `press`, `library`, `atelier` |
| `starfarer` | Starfarer | `observatory`, `library`, `watch` |
| `helper` | Helper | `workshop`, `garden`, `press`, `kiosk` |

If none of a role's preferred kinds exist on a map, the agent stays at the kiosk. A map does not need every kind — for example Dewdrop Square has no `watch`, so wardens fall back to `court`.

**Placing good anchors.** Find a spot in front of a building's door or front wall, a little below the wall base on screen, on open ground inside a `nav.walk` polygon, outside every `nav.block` polygon and connected to the kiosk. Remember an agent sprite is **~112 world pixels tall** (`SPRITE_WORLD_H` in `src/web/game/sprites.ts`) at the 1920×1080 logical world — leave room so the character overlaps the wall base, not the roof. Use the art generator's anchors or the browser debug helper (`window.__agentGarden.debugState()`) to check positions and `navCheck` routes; for builtin maps, add/extend the entry in `tests/mapsNav.test.ts`.

### Rest spots

`rest` coordinates are world positions where finished/idle children nap (with a 💤 bubble). Put them on benches, logs, docks or sunny patches. Nappers take free slots on an offset grid around each spot at 54 px minimum spacing, so they sit side by side without stacking.

### Ambient particles

| Type | Behaviour |
| --- | --- |
| `petals` | Soft 2-tone petal pixels drifting and tumbling downward |
| `leaves` | Similar, larger/greener, slower and windier |
| `snow` | Small white dots falling gently |
| `fireflies` | Warm glowing dots wandering with pulsing alpha (additive) |
| `embers` | Glowing specks rising and fading |
| `sparkles` | Static twinkling motes |
| `clouds` | Soft drifting cloud-shadow blobs crossing the map (tint = `color`) |
| `birds` | Flapping bird silhouettes crossing the map (tint = `color`) |

`count` is halved-ish under `prefers-reduced-motion`, and everything can be turned off with the ambient switch in Help/settings.

## How the builtin maps are made

All nine builtin backgrounds (garden-square, lantern-works, tidewater-pier, frostpeak-observatory, moonpetal-market, riverside-market, pinehollow-camp, lagoon-docks, amberfield-farm) are AI-generated for this repo with **Seedream 5.5** (`seedream/5-5-text-to-image`) through kie.ai, at 16:9 / 1.5K (~2048×1152). Every prompt asks for a **full-bleed** scene — no sky, no horizon line, no floating island — so the artwork runs off all four edges; prompts and the shared full-bleed style block are checked into `tools/kie/generate.py`, and raw PNGs live in `tools/kie/raw/` (gitignored). Each raw PNG is upscaled to ~4K with the SeedVR2-3b model on image-upscaling.net (`tools/kie/upscale_maps.py`, output in `tools/kie/raw-upscaled/<id>.webp`, gitignored), then exported at **3840×2160** for the web while the manifest keeps the 1920×1080 logical world. Everything downstream is deterministic and local:

```
tools/kie/
├─ generate.py             full-bleed map prompts + kie.ai client (createTask → poll recordInfo → download raw PNG)
├─ upscale_maps.py         uploads raw/<id>.png to image-upscaling.net (SeedVR2-3b, 8 MPx) → raw-upscaled/<id>.webp
├─ generate_characters.py  10 role sprite prompts + kie.ai client (transparent PNG)
├─ finalize_chars.py       trim transparent margins, normalize to 320 px tall → assets/sprites/<role>.png
├─ generate_sheets.py      animation sheet prompts + kie.ai image-to-image client (chroma background) → raw-sheets/<role>-<kind>.png
├─ finalize_sheets.py      key, segment, baseline-anchor, 48-colour quantize → assets/sprites/sheets/<role>.png + .json + index.json + previews
├─ raw/                    raw Seedream map outputs (gitignored)
├─ raw-upscaled/           4K-ish upscaler outputs, preferred by finalize.py (gitignored)
├─ raw-chars/              raw Seedream character outputs (gitignored)
├─ raw-sheets/             raw Seedream sheet outputs (gitignored)
├─ previews/sheets/        labelled contact-sheet previews (gitignored)
├─ maps_meta.py            one MAPS dict per map: name, tagline, description, mood, accent, sky, stations, rest, ambient, light, walk, obstacles, water (derives nav = {walk, block} at import)
└─ finalize.py             cover-crop 16:9 → LANCZOS resize to 3840×2160 + unsharp mask → highest WebP quality ≤1.9 MB (MAX_WEBP_BYTES) + 640×360 thumb JPG → maps/<id>/map.json
```

`finalize.py` prefers `raw-upscaled/<id>.webp` when present and otherwise falls back to `raw/<id>.png`, resizing it to 4K itself. The logical world stays 1920×1080: anchors are normalized `[x/1920, y/1080]` regardless of the image's pixel size.

- **Regenerate a background** (only when you want new art; needs `KIE_API_KEY`, costs credits; `--force` regenerates all, no flag only fills missing maps):

```bash
KIE_API_KEY=... python3 tools/kie/generate.py --only garden-square
UPSCALER_CLIENT_ID=... python3 tools/kie/upscale_maps.py --only garden-square   # → raw-upscaled/garden-square.webp (skips existing)
npm run art          # = python3 tools/kie/finalize.py
```

`upscale_maps.py` reads its client id from `UPSCALER_CLIENT_ID` (never commit it), is sequential, skips maps that already have an upscale, and accepts `--only <id>` (repeatable) or `--all`. The service's free quota is small (~10 images of 8 MPx per day), so don't re-run finished maps.

- **Regenerate character animation sheets** (needs `KIE_API_KEY`; image-to-image from `assets/sprites/<role>.png`, ~5 credits per 1.5K sheet — 10 roles × 2 sheets: `locomotion` and `actions`):

```bash
KIE_API_KEY=... python3 tools/kie/generate_sheets.py --all
python3 tools/kie/finalize_sheets.py --all   # writes assets/sprites/sheets/ + previews, rebuilds index.json
```

- **Move stations, retune ambient/water/obstacles, edit copy** (free, no API): edit the relevant entry in `MAPS` in `tools/kie/maps_meta.py` (stations, rest, ambient, light, walk, obstacles, water, copy, palette), then `npm run art` — it re-exports images when `raw-upscaled/` or `raw/` exists and rewrites every `maps/<id>/map.json` (the manifest's `nav` is derived from `walk` + `obstacles`; `water` is omitted when empty). There are no separate `LIGHT`/`NAV`/`BLOCK`/`WATER`/`AMBIENT_EXTRA` dicts any more — everything lives per map in `MAPS`.
- **Anchors are normalized** `[x/1920, y/1080]` on the logical 1920×1080 world (the image file is 3840×2160). After changing a station, open the app in demo mode and check that the character stands on a path / doorstep at the front of a building — not on its painted roof — outside any `nav.block` polygon and connected to the kiosk; `npm test` includes `tests/mapsNav.test.ts`, which checks every builtin map's anchors and routes. `window.__agentGarden.debugState()` lists every actor's `pos` and `target` plus `navCheck`; the browser console is your friend.
- **Rest spots** should sit on benches, docks or clear paths; nappers take free slots around each spot at 54 px minimum spacing, and each rest anchor gets the same walkable/outside-obstacle/connected checks as a station.
- **Water areas** (`water.flow` / `water.areas` in `maps_meta.py`) should trace painted water, with `flow` matching the current direction; **obstacles** (`obstacles`) should cover buildings, roofs, trees and fountains. Because there are no anchor carve-outs, keep station and rest anchors off obstacles and inside `walk` rather than relying on the grid to patch them.
- **Duplicate station kinds** are expected: give stations unique ids (`workshop-1`, `workshop-2`, …) and repeat a kind wherever the painting has another building for it — `pickStation()` balances agents across them by usage.

Requires `python3` with Pillow (`pip install pillow`) for `npm run art` and `finalize_sheets.py`. The generators and `upscale_maps.py` use only the Python standard library (`upscale_maps.py` shells out to `curl`, which ships with macOS and Linux).

## Using your own artwork instead

You don't need Seedream or the scripts. Put any background image in a mod folder, read pixel positions from your image and divide by its width/height to get normalized station coordinates, then ship a `mod.json`. Ambient, palette and mood are optional. See [MODS.md](MODS.md).
