# Changelog

All notable changes to Agent Garden are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-23

First public release: a local, read-only bridge and pixel-art diorama for
watching OpenCode, Claude Code and Codex sessions at work.

### Added

- **Local bridge** — a zero-framework Node (≥ 20) server that polls adapters,
  merges sessions into one `GardenSnapshot`, streams only changed snapshots
  over SSE, and serves the built web app. Read-only toward agent tools; the
  only state it owns is its demo toggle, project list and discovery-scope
  settings.
- **Three harness adapters** — OpenCode (local HTTP API), Claude Code
  (`~/.claude/projects/**/*.jsonl` and subagent logs) and Codex
  (`~/.codex/sessions/**/rollout-*.jsonl`), each scoped to recent sessions
  inside the watched project root. Agents wear **real harness logo badges** —
  OpenCode, Claude spark, OpenAI/Codex and DeepSeek marks, a play-flower for
  Demo and a pixel robot for Generic — rendered as 160×160 PNGs from committed
  SVGs and shown in the HUD and on canvas bubbles; unknown, missing or hostile
  harness values fall back to the generic robot.
- **Pixel-art diorama** — PixiJS v8 + pixi-viewport renderer with depth-sorted
  actors, cover-clamped zoom (never zooms out past cover, up to 3.8× on the
  mipmapped 4K art), light-aware cast shadows, pixel emoji bubbles, harness logo
  badges and lifecycle effects (hop + party popper on done, bounce + "!" when
  waiting for permission, boom + puff on failure).
- **Original pixel-art emoji sheet** — one 768×672 sheet (8×7 grid of 96×96
  cells holding 50 icons, each hand-drawn on a 24×24 grid and nearest-upscaled
  4×) with JSON frame metadata, built by `tools/emoji/build_emoji_sheet.py` and
  sliced into shared sub-textures at runtime (`EMOJI_TEX_SIZE = 96`); replaces
  per-icon PNGs and falls back to the gear/helper icons if a frame is missing.
- **Animated role characters with a rig fallback** — ten AI-generated role
  sprites, each with 7-row pixel-art animation sheets (walk down/up/right,
  idle, role-specific work, nap, cheer; six frames per loop) on one shared
  palette. Roles without a complete sheet fall back to a skinned 8-bone mesh
  rig with per-role landmarks.
- **Role heuristics** — stock agent names from OpenCode, Claude Code and Codex
  resolve to roles out of the box (`keeper`, `artisan`, `scout`, `painter`,
  `inspector`, `warden`, `gardener`, `scribe`, `starfarer`, `helper`), and
  newer/non-coding names land sensibly (`social-media` → Painter,
  `inventory`/`support` → Keeper, `data` → Scout, `copy`/`blog` → Scribe);
  unknown, empty or hostile names fall back to Helper and invalid overrides are
  ignored. `agent-garden.config.json` and mods can remap or dress them.
- **Nine 4K full-bleed maps** — `garden-square`, `lantern-works`,
  `tidewater-pier`, `frostpeak-observatory`, `moonpetal-market`,
  `riverside-market`, `pinehollow-camp`, `lagoon-docks` and
  `amberfield-farm`. Each is a 3840×2160 WebP background with its own light
  position, 10–12 stations, rest spots, walkable polygons, optional obstacle
  polygons, water ripple overlay and ambient life (petals, leaves, snow,
  fireflies, embers, sparkles, cloud shadows, birds).
- **Navigation, right-hand crowd steering and walkability checks** — pure,
  tested A* path-finding on a 96×54 walkability grid with obstacle polygons
  carved out. `findPath` returns no route when a target is unreachable instead
  of cutting straight across blocked ground, there are no artificial anchor
  carve-outs, and all nine builtin maps are retuned and verified
  (`tests/mapsNav.test.ts`) so every station/rest anchor lies inside walkable
  art, outside obstacles and connected to the kiosk. Walkers pass with
  right-hand steering (`walkerSteering`: deterministic leader/yielder, follower
  gap slowing, stationary-blocker side-step with a speed floor, crossing
  prediction, smoothed speed/steer, nav-checked lateral steps), and only
  stationary bodies resolve overlaps — agents never stack, jitter head-on or
  get shoved backward along paths.
- **Map gallery, mods and config** — in-app gallery with thumbnails,
  project-local mods (`mods/<pack>/mod.json`) that add roles and maps
  (`background` must be a raster image inside the mod's real folder), and
  `agent-garden.config.json` for map, port, ambient, role overrides and extra
  projects.
- **Demo mode** — a scripted troupe of eleven agents across all three harnesses
  (`--demo`, `?demo=1` or the Demo button) for exploring every map without
  running a coding agent.
- **Project switcher and discovery scope** — switch the watched project from
  the top bar without restarting the bridge; projects are discovered from every
  adapter only inside the folders you choose, with manually added folders and
  the watched root always listed. Stale engine ticks from older project/demo
  epochs are dropped, project switches are serialized, and out-of-order client
  adoption responses are ignored.
- **First-run onboarding and folder browser** — a "Where do your projects live?"
  dialog on first launch with a bridge-side folder picker (returns the folder
  path, parent and non-hidden immediate subdirectory names only — never file
  contents) that aggregates nested projects when you pick a parent folder.
  Skippable, and reopenable from the top-bar Project pill.
- **Chronicle, Crew and Inspector** — narrated event feed, crew list grouped by
  location, and a job card with role, harness, parent job, current tool and
  hint, model, elapsed time, tokens and cost, plus a **Focus on map** action.
- **Multi-provider Garden radio (opt-in)** — a top-bar music panel accepting
  YouTube (playlist/video/music/shorts/embed/live/youtu.be/raw IDs), Spotify
  (playlists, tracks, albums, artists, `intl-xx`/embed links, `spotify:` URIs),
  Apple Music (playlist/album/song), SoundCloud (tracks, sets, private shares),
  Deezer (track/album/playlist) and direct http(s) audio files
  (`.mp3 .m4a .aac .ogg .oga .opus .wav .flac .weba`), with an inline error for
  anything else. YouTube uses a hidden IFrame player — loaded only after you
  save a link and press play, with a 10 s API watchdog and 9 s player-ready
  timeout — and adds a scrollable **Tracks** selector for playlists
  (`playVideoAt`, titles from public oEmbed after playback starts, "Track N"
  fallback). Spotify / Apple Music / SoundCloud / Deezer render a paused card
  and mount only their official embed iframe after you press **Load**; direct
  audio mounts a native `<audio controls>` after **Load audio player**. Saved
  choices persist per provider in `localStorage['agent-garden:music']` with
  canonical URLs re-derived on read; legacy YouTube entries still load. Nothing
  from any provider loads before that gesture.
- **Ambient sound mixer + Garden life** — seven synthesized Web Audio nature
  beds (rain, wind, crickets, birds, stream, campfire, waves) behind a soft
  master chain (default master 60): rain is a smooth stereo pink wash with
  sparse warm drops and snores are soft nasal harmonic inhales (with an
  occasional soft snort) rather than broadband noise. Curated generic presets
  (**Morning**, **Woodland**, **Gentle rain**, **Fireside dusk**,
  **Starry night**, **Sea breeze**, **Off**) are curated bed mixes counted as
  active only on an exact match; each builtin map maps internally to a default
  preset applied on first run and followed on map switches until the mix is
  customised. **Garden life** (on by default at volume 45, with its own toggle
  and volume) adds soft synthesized agent cues for on-screen actors: per-role
  work signatures, footsteps, snores and a done chime, gated by
  `allowAgentCue` over an in-page cue bus and soft SFX bus. Bed loudness is
  balanced so all seven sounds (including the birds) and Garden life cues are
  clearly audible out of the box. No audio files, no downloads; the mixer
  attempts to start on mount and resumes on the first click, tap or key press
  anywhere on the page, so saved/default-on sounds work after a reload without
  toggling; the "click anywhere to start audio" banner stays visible whenever
  audio is paused or suspended. `localStorage['agent-garden:ambient']` is
  version 2 (`master`, `sounds`, `agents`); older configs are normalized and
  the effective config is stored on first mount.
- **Hardened local bridge** — Host allowlist (`localhost`/`*.localhost`, IP
  literals, local hostname, `*.local`, `*.ts.net`, `*.trycloudflare.com`, plus
  `AGENT_GARDEN_ALLOWED_HOSTS` with leading-dot suffix matching) returns 403;
  `/api/*` and write requests carrying an `Origin` header must come from an allowed host (403 otherwise); writes
  require `Content-Type: application/json` (415 otherwise); JSON bodies are
  capped at 16 KB with oversized bodies drained; every response sends
  `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Content-Security-Policy: frame-ancestors 'none'` and
  `Referrer-Policy: no-referrer`; mod static serving allows only raster images
  and `.json` with realpath containment; mod map backgrounds must be raster
  images; CSS backdrop URLs are restricted to local `/assets/maps/` or
  `/mods/` paths; SSE/static stream errors clean up; the bound server keeps a
  permanent error handler.
- **Cross-platform launch with clear safety warnings** — one-command launchers
  on macOS, Linux and Windows: `start.sh`, symlink-safe `start.command`, CRLF
  `start.bat`, `scripts/start.mjs`, `scripts/dev.mjs` and shared
  `scripts/launch-utils.mjs` (Node 20+ checks, install/build only when needed,
  forwarded args, `--lan` phone URLs, no `shell: true` or `.cmd` shims,
  Windows-safe npm invocation, `fileURLToPath` root resolution for Windows
  drive letters, Node-based executable-bit setting, `.gitattributes` LF/CRLF
  rules). CLI flags add `-h`/`-v`, never swallow a following flag as a value
  (`--host --lan`), detect loopback vs any other bind, and print a clear
  `warning  no authentication or TLS…` block for every non-loopback bind (plus
  a `network  bound to <host>` line for explicit LAN hosts).
- **Adapter caching** — the Claude Code adapter caches resolved slug→cwd by
  project-directory mtime and prunes removed dirs; the Codex adapter caches
  directory walks/file lists by dir mtime, keeps a bounded 600-entry head cache,
  refreshes hot files' mtimes with a periodic full re-stat and dedupes in-flight
  scans.
- **Resilient by default** — missing map/emoji/badge assets are tolerated per
  file (`Promise.allSettled` with `helper`/gear/`generic`/null fallbacks);
  unknown harnesses get the generic robot badge; unknown, empty or hostile agent
  names get Helper; malformed storage, settings or mod data is ignored or
  clamped without crashing the bridge or the garden.
- **Launch and deploy** — `--lan` (or `--host 0.0.0.0`) to open the garden from
  a phone on the same network with printed phone URLs, a `Dockerfile` +
  `docker-compose.yml`, and `docs/DEPLOY.md` covering local, phone,
  Tailscale/Cloudflare/SSH tunnels, always-on services, Docker and VPS setups.
- **Community files** — issue forms, PR template, `SECURITY.md`,
  `CODE_OF_CONDUCT.md` and `CHANGELOG.md`. Validation runs locally via
  `npm run typecheck`, `npm test`, `npm run build` and `npm run smoke`.

### Changed

- Garden radio network use is opt-in per provider: nothing external loads until
  you save a link and press play (YouTube IFrame API, then public oEmbed
  titles) or **Load** (provider embeds and direct audio). The footer's change
  button now reads **Change music**.
- Tests expanded to 16 vitest suites — roles, reducer, maps, mapsNav, nav, rig,
  crowd, projects, youtube/providers, ambient audio, agent sounds, harness
  badges/emoji sheet, HTTP guard, adapter caches, launcher helpers and CLI args
  — alongside the end-to-end smoke check.

[0.1.0]: https://github.com/Xelson431/agent-garden/releases/tag/v0.1.0
