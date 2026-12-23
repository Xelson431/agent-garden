# Mods

Mods let a project customise its garden without forking Agent Garden: dress custom agent names in existing roles, or add entirely new dioramas to the map gallery.

## Where mods live

The bridge scans `<projectRoot>/<dir>` for every entry in `mods` (default: `["mods"]`) and loads each **sub-folder** that contains a `mod.json`.

```
your-project/
└─ mods/
   ├─ example-role-pack/
   │  └─ mod.json
   └─ studio-rooftop/
      ├─ mod.json
      └─ rooftop.png
```

Point `mods` at another folder from `agent-garden.config.json` if you prefer:

```json
{ "mods": ["mods", ".agent-garden/mods"] }
```

## `mod.json` schema

```jsonc
{
  "name": "Studio Rooftop Pack",         // display name (optional, defaults to folder name)
  "version": "1.0.0",                    // optional
  "description": "…",                    // optional, one line
  "roles": [                             // optional — same rules as config "roles"
    { "match": "release-captain", "role": "keeper" },
    { "match": "studio-*", "role": "painter" }
  ],
  "maps": [                              // optional — extra maps for the gallery
    {
      "id": "studio-rooftop",            // required, unique across all maps, [a-z0-9-_]
      "name": "Studio Rooftop",          // required
      "tagline": "Golden hour above the city.",   // required, one line
      "description": "Our shared rooftop.",       // optional
      "mood": "Golden hour",             // optional pill label in the gallery
      "background": "rooftop.png",       // required, raster image path relative to the mod folder (png/jpg/webp/gif/avif)
      "width": 1920,                     // optional; PNG size is detected automatically (other formats default to 1920×1080)
      "height": 1080,
      "palette": { "accent": "#f6b24a", "sky": "#3a3266" }, // optional
      "stations": [                      // required — where agents stand
        { "id": "kiosk", "kind": "kiosk", "label": "Rooftop Board", "at": [0.5, 0.6] },
        { "id": "workshop", "kind": "workshop", "label": "Workbench", "at": [0.42, 0.54] },
        { "id": "garden", "kind": "garden", "label": "Planter boxes", "at": [0.6, 0.7] }
      ],
      "rest": [[0.55, 0.68], [0.3, 0.72]],       // optional napping spots, normalized
      "light": [0.2, 0.15],                       // optional sun/moon position (normalized) for cast shadows
      "nav": {                                    // optional walkable + obstacle polygons
        "walk": [[[0.38, 0.56], [0.62, 0.56], [0.66, 0.72], [0.4, 0.74]]],
        "block": [[[0.44, 0.44], [0.56, 0.44], [0.56, 0.52], [0.44, 0.52]]]
      },
      "water": {                                  // optional animated ripple overlay
        "flow": [0.3, 0.2],
        "areas": [[[0.05, 0.75], [0.25, 0.75], [0.25, 0.9], [0.05, 0.9]]]
      },
      "ambient": [                                // optional particles
        { "type": "fireflies", "count": 12, "color": "#ffd98a" }
      ]
    }
  ]
}
```

### Roles

- `role` must be one of: `keeper`, `artisan`, `scout`, `painter`, `inspector`, `warden`, `gardener`, `scribe`, `starfarer`, `helper`. An unknown role in a mod's `roles` list causes that mod to be skipped with a warning; invalid entries in the project config are ignored.
- `match` is either an exact agent name (case-insensitive) or a prefix ending in `*`.
- Overrides are checked in order: `agent-garden.config.json` `roles` first, then mods in directory order, then the built-in heuristics. Unknown or odd agent names fall back to `helper`.

### Maps

- Coordinates are **normalized** `[0..1]` against the background image (`x` → width, `y` → height). For a 1920×1080 image, pixel `(960, 650)` is `[0.5, 0.602]`. Mod images can be any size (the builtin maps ship 3840×2160 textures over a 1920×1080 logical world).
- Every map must contain at least one station with `"kind": "kiosk"` — it's where root sessions and the keeper stand, and where job tickets fly from; the first kiosk is used.
- Station `kind` values match role preferences (`workshop`, `library`, `atelier`, `court`, `watch`, `garden`, `press`, `observatory`, …). Any unknown kind simply won't be picked by default role routing; sessions fall back to the kiosk. You can place several stations of the same kind (give each a unique `id`, e.g. `workshop-1`, `workshop-2`): agents are spread across the least-used one, so extra buildings get staffed instead of ignored.
- `background` must be a raster image (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif` or `.avif`) inside the mod folder. Paths that escape (`../`), symlinks pointing outside the mod folder, missing files or non-raster files (SVG/HTML) cause the whole mod to be skipped with a warning. PNG dimensions are detected automatically; other raster formats use `width`/`height` or default to 1920×1080.
- Map `id`s must not collide with builtin maps or other mods; a colliding mod is skipped, last-wins never happens.
- Ambient `type`: `petals`, `leaves`, `snow`, `fireflies`, `embers`, `sparkles`, `clouds`, `birds`.
- `light` is `[x, y]` (0..1) where the sun/moon sits; `nav.walk` is a list of ≥3-point polygons (also 0..1) covering open ground, `nav.block` carves obstacle polygons out of it (there are no anchor carve-outs — every station and rest anchor must sit inside `nav.walk`, outside `nav.block` and connect to the kiosk), and `water` adds a ripple overlay over its `areas` polygons drifting along `flow`. All are optional — omit them and the map uses straight-line walking, no cast shadows, no obstacles and no water overlay. Malformed entries are ignored. See [MAPS.md](MAPS.md) for the full schema.

## Security & failure behaviour

- A broken mod never crashes the garden: errors are logged to the bridge console and that mod is ignored while everything else keeps working.
- Mod assets are served only from inside the mod's own folder under `/mods/<folder>/<file>`; traversal attempts and symlink escapes get a 404.
- Only raster images (`.png/.jpg/.jpeg/.webp/.gif/.avif`) and `.json` are served from mod folders — never HTML, JavaScript or SVG. Mod map backgrounds must be raster images too.
- Mods are plain data (JSON + images). They cannot execute code. If a future version adds custom scripts/themes, it will be explicitly opt-in.

## Example

This repo ships [`mods/example-role-pack`](../mods/example-role-pack/mod.json) so running the bridge from this repository already demonstrates a loaded mod in the gallery ("1 mod loaded"). It only contains role overrides, so it is safe anywhere.

## Testing a mod

1. Start the bridge from the project that contains `mods/<your-mod>/`.
2. Open the map gallery: your map appears with a **Mod · <name>** ribbon.
3. Or call the API:

```bash
curl -s http://127.0.0.1:4317/api/maps | jq '.mods, (.data[].id)'
```

See [MAPS.md](MAPS.md) for the full manifest reference and tips for placing stations.
