<div align="center">

# 🌱 Agent Garden

### Your coding agents, living in a tiny pixel-art village.

**Watch your coding agents live and work in a tiny pixel-art village — locally, read-only, in one command.**

OpenCode, Claude Code and Codex sessions show up in one cozy diorama, each wearing its harness logo badge. Agents walk to their stations, hammer and paint, raise a bubble with the running tool, nap on benches when the job is done, and path-find around ponds and roofs without ever stacking. Nine full-bleed 4K maps, animated pixel-art agents, one original pixel-art emoji sheet, a multi-provider Garden radio and a synthesized ambient mixer with soft garden-life sounds.

No config. No plugin. No writes. Just a garden.

[![License: MIT](https://img.shields.io/badge/license-MIT-f6b24a?style=flat-square)](LICENSE)
[![Node ≥ 20](https://img.shields.io/badge/node-%E2%89%A520-7cc36b?style=flat-square)](https://nodejs.org)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-e9818f?style=flat-square)](CONTRIBUTING.md)
[![Local only · no telemetry](https://img.shields.io/badge/local--only-no%20telemetry-7cc8dc?style=flat-square)](SECURITY.md)
[![PixiJS v8](https://img.shields.io/badge/PixiJS-v8-e9818f?style=flat-square)](https://pixijs.com)
[![React 19](https://img.shields.io/badge/React-19-7cc8dc?style=flat-square)](https://react.dev)

<img src="docs/screenshots/hero-garden-square.jpg" alt="Agent Garden — Dewdrop Square with the demo troupe working, waiting and napping" width="100%" />

**See it move** — the demo troupe at work in Dewdrop Square.

<img src="docs/screenshots/demo.gif" alt="Animated demo of Agent Garden: agents walking between stations, working with tool bubbles and napping on benches" width="100%" />

**Jump to:** [Quick start](#quick-start) · [On your phone](#on-your-phone) · [What's inside](#whats-inside) · [What am I looking at?](#what-am-i-looking-at) · [Nine places](#nine-places-to-work) · [Harnesses](#three-harnesses-one-garden) · [Make it yours](#make-it-yours) · [Under the hood](#under-the-hood) · [Docs](#docs) · [Roadmap](#roadmap)

</div>

---

## Quick start

**Prerequisite:** [Node.js 20 or newer](https://nodejs.org) and git.

```bash
git clone https://github.com/Xelson431/agent-garden.git
cd agent-garden
./start.sh                # macOS / Linux — installs deps, builds once, opens the browser
```

| You're on | Start it with |
| --- | --- |
| macOS / Linux | `./start.sh` (or double-click `start.command` on macOS) |
| Windows | double-click `start.bat`, or run `.\start.bat` in PowerShell / `start.bat` in `cmd` |
| Any OS, manual | `npm install && npm start` (flags: `npm start -- --demo`) |
| Watching another project | `cd ~/work/my-app && node /path/to/agent-garden/dist/node/cli.js --root .` |
| A global command | `cd agent-garden && npm link`, then `agent-garden` from any project |
| Docker | `docker compose up --build` — see [docs/DEPLOY.md](docs/DEPLOY.md#option-e-docker-and-compose) |

The launchers check Node 20+, install dependencies and build only when needed, forward every flag, and open **http://127.0.0.1:4317**. Leave the bridge running and start **OpenCode, Claude Code or Codex in the same project** — sessions appear within a second.

**No agent running yet?** Press **Demo** in the app, open `?demo=1`, or run `./start.sh --demo` to watch a scripted troupe of eleven agents across all three harnesses.

### CLI options

| Flag | What it does |
| --- | --- |
| `--port <n>` | Port for the local web UI (default `4317`; auto-picks the next free port if unset) |
| `--host <h>` | Bind address (default `127.0.0.1`; non-loopback binds warn that there is no auth or TLS) |
| `--lan` | Shorthand for `--host 0.0.0.0`: print phone URLs for your Wi-Fi (an explicit `--host` wins) |
| `--map <id>` | Default map id, or a mod map id |
| `--demo` | Start in demo mode (scripted agents; no coding agent needed) |
| `--root <dir>` | Watch another project instead of the current directory |
| `--config <file>` | Use a specific `agent-garden.config.json` |
| `--open` / `--no-open` | Force or suppress opening the browser |
| `--verbose` | Log adapter and request details |
| `--version` / `--help` (`-v` / `-h`) | Print the version or help text |

Value flags never swallow a following flag (`--host --lan` still binds all interfaces). Config can also live in the project as `agent-garden.config.json` — see [agent-garden.config.example.json](agent-garden.config.example.json).

---

## On your phone

```bash
./start.sh --lan          # or: npm run lan
```

```text
  http://localhost:4317
  phone   http://192.168.1.24:4317
  Open the phone URL on the same Wi-Fi (tap once to enable sound).
```

Open the `phone` URL on a phone on the same Wi-Fi. Tap anywhere once to start sound; onboarding, the folder picker, the job-card bottom sheet and the Crew/Chronicle drawers all work on mobile down to 360 px. `--host 0.0.0.0` works too.

> **Trust warning:** there is no login or TLS. Anyone on the same network can open the garden, change projects/settings, and browse folder names via the folder picker (never file contents). Use `--lan` only on networks you trust. Custom hostnames or tunnels need `AGENT_GARDEN_ALLOWED_HOSTS` — see [docs/DEPLOY.md](docs/DEPLOY.md).

<p><img src="docs/screenshots/mobile-inspector.jpg" alt="Agent Garden on a phone, inspector bottom sheet open" width="38%" /> <img src="docs/screenshots/mobile-map.jpg" alt="Agent Garden on a phone, full-bleed map" width="38%" /></p>

Firewall notes, tunnels, always-on services, Docker and a remote VPS: [docs/DEPLOY.md](docs/DEPLOY.md).

---

## What's inside

- **A window, not a table.** Dashboards print `fixer: tool=running`; Agent Garden shows the fixer at the forge with a wrench bubble, and the validator waiting at the town hall steps with a red **!** because the session needs your permission.
- **Read-only and private by design.** The bridge reads OpenCode's local API and the Claude Code / Codex session logs, and never writes to any of them. Nothing leaves your machine unless you opt in: Garden radio stays offline until you save a link and press play or **Load**; all sounds are synthesized in-browser with the Web Audio API (no audio files, no network).
- **Nine handcrafted 4K maps.** Full-bleed scenes that fill the frame corner to corner, each with its own stations, lighting, water, ambient life and default mood mix — from a morning village square to an aurora observatory and a lantern-lit canal town.
- **Characters that feel alive.** Ten roles animate with pixel-art sheets (walk, work, nap, cheer) and a rigged mesh fallback, on one shared palette. Speech bubbles use one original hand-drawn pixel emoji sheet, pinned with real harness logos. A* routing keeps agents on paths and bridges, and right-hand steering stops crowds from stacking or jittering.
- **Garden radio + ambient sounds.** Paste a YouTube playlist, video, Spotify, Apple Music, SoundCloud, Deezer or direct audio link; YouTube playlists get a clickable **Tracks** list. Seven synthesized nature beds (**Morning**, **Woodland**, **Gentle rain**, **Fireside dusk**, **Starry night**, **Sea breeze**, **Off**) plus **Garden life** work cues, footsteps, snores and a done chime sit in the same panel. Sound is on by default and starts on your first click, tap or key press anywhere; your mix, music link, playlist choice and volume are saved locally in your browser and restored on refresh.
- **Made to be yours.** Roles are a four-line config. Maps are JSON + an image. Drop a folder into `./mods/` to add your own place and rules. New sources plug in behind one tiny adapter interface.
- **Hardened local bridge.** Host allowlist, Origin checks on API writes, JSON-only bodies, anti-framing/no-referrer/nosniff headers, raster+JSON mod sandbox, and a loud no-auth warning on any non-loopback bind.

---

## What am I looking at?

| In the garden | In the session stream |
| --- | --- |
| 🏛 **The keeper at the notice board** | A root session that delegated to subagents (or a manager-shaped agent); tickets fly out to workers. |
| 🚶 **A solo root coder walks to their station** | A root session with no children heads to its role's station; the notice board stays unstaffed. |
| 🧭 **A worker walks around the pond** | A subagent appears; A* routes it over paths and bridges to forge, glasshouse, easel, hall steps or lighthouse. |
| 💬 **A bubble with a pixel icon + logo badge** | The current tool call (laptop for shell, book for read, pen for edits, magnifier for grep, globe for web, test tube for tests…). |
| ❗ **A red "!" bubble and a bounce** | The session is waiting for your permission. |
| 💤 **Napping on a bench** | The session finished or went idle; it fades out after a while (it stays in its harness). |
| 💥 / 🎉 **A puff or a happy hop** | The session failed, or a job completed. |

Click any character (or pick them from **Crew**) to open their **job card**:

<img src="docs/screenshots/inspector.jpg" alt="The Agent Garden inspector card showing a Scout working on a glob search" width="100%" />

- **Chronicle** (bottom-left) narrates who picked up what, who finished, who needs you — click a line to fly there.
- **Crew** lists everyone on the map with portraits, harness badges and live state dots.
- **Project pill** (top-left) opens the project switcher. On first run a short dialog asks where your projects live; discovered projects are limited to those folders, and each project remembers its own map.
- **Garden radio** (music-note button) holds the music player and the ambient mixer. Drag to pan, pinch or scroll to zoom; zoom-out stops at cover so the painting always fills the screen.

### Emoji cheat sheet

<p align="center"><img src="assets/icons/emoji/emoji-sheet.png" alt="Agent Garden's pixel-art emoji sheet: 50 hand-drawn icons on an 8×7 grid" width="72%" /></p>

Every bubble and particle icon comes from this one original 768×672 pixel-art sheet — 50 icons on an 8×7 grid of 96×96 cells, drawn on a 24×24 grid and nearest-upscaled 4×. Redraw any icon in `tools/emoji/build_emoji_sheet.py` and re-run it.

---

## Nine places to work

Every map is a dense **full-bleed** 3840×2160 scene — buildings, paths, water and trees run off all four edges, with no sky or floating island. **Dewdrop Square** (Morning) is the hero shot at the top. The other eight:

<table>
<tr>
<td width="50%"><img src="docs/screenshots/map-lantern-works.jpg" alt="Lantern Works at dusk" /><br /><strong>Lantern Works</strong> — Dusk<br /><sub>Lantern-lit guildhouses, a glasshouse of inventors, a forge with a waterwheel, bridges over a winding canal, a clock tower, lit shopfronts and strings of warm bulbs filling every street.</sub></td>
<td width="50%"><img src="docs/screenshots/map-tidewater-pier.jpg" alt="Tidewater Pier at sunrise" /><br /><strong>Tidewater Pier</strong> — Sunrise<br /><sub>A striped lighthouse on the rocks, an observatory hill, rows of gabled harbor houses, a boatwright's shed, market stalls, long piers, rowboats and sparkling turquoise water across the lower and right frame.</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/map-frostpeak-observatory.jpg" alt="Frostpeak Observatory under the aurora" /><br /><strong>Frostpeak Observatory</strong> — Aurora night<br /><sub>A domed observatory, glasshouse library, watchtower, snow-covered lodges, a glowing forge, steaming hot springs and frozen streams winding through snowy pines — corner to corner.</sub></td>
<td><img src="docs/screenshots/map-moonpetal-market.jpg" alt="Moonpetal Market at blue hour" /><br /><strong>Moonpetal Market</strong> — Blue hour<br /><sub>A pagoda, teahouse clock tower, glowing glasshouse, canals with a red arched bridge and floating lanterns, packed rows of teal-roofed shops and blooming cherry trees filling every corner.</sub></td>
</tr>
<tr>
<td width="50%"><img src="docs/screenshots/map-riverside-market.jpg" alt="Riverside Market in spring" /><br /><strong>Riverside Market</strong> — Spring midday<br /><sub>Timber shopfronts and roofs edge to edge, a stone town hall, bookshop conservatory, brick forge, two plazas with fountains, striped stalls, cherry blossoms and a blue river with stone bridges and boats.</sub></td>
<td width="50%"><img src="docs/screenshots/map-pinehollow-camp.jpg" alt="Pinehollow Camp in the forest" /><br /><strong>Pinehollow Camp</strong> — Forest afternoon<br /><sub>A big log lodge, canvas supply tents, a smithy, a painter's cabin, a fenced kitchen garden, a lookout tower, a forest stream with waterfalls and a telescope deck beneath towering pines.</sub></td>
</tr>
<tr>
<td><img src="docs/screenshots/map-lagoon-docks.jpg" alt="Lagoon Docks over turquoise shallows" /><br /><strong>Lagoon Docks</strong> — Tropical morning<br /><sub>Thatched and tin-roofed stilt houses, a clock house, a lighthouse islet, a boat shed, boardwalks and piers crisscrossing clear turquoise water, a coral tidepool garden, palms and boats filling every corner.</sub></td>
<td><img src="docs/screenshots/map-amberfield-farm.jpg" alt="Amberfield Farm in autumn" /><br /><strong>Amberfield Farm</strong> — Autumn afternoon<br /><sub>A red barn, white farmhouse, windmill, glasshouse studio, cider press, forge, stone watermill and fenced harvest gardens around a duck pond, stream, bridges and golden wheat fields under autumn maples.</sub></td>
</tr>
</table>

<img src="docs/screenshots/map-gallery.jpg" alt="Map gallery with the builtin presets and a card explaining how to build your own" width="100%" />

Every map is data: artwork plus hand-tuned station anchors, obstacles, flowing-water maps and ambient recipes in `maps/<id>/map.json` (generated from `tools/kie/maps_meta.py`). Tests check that every anchor sits on walkable art, outside obstacles and connected to the notice board. Adding another place is a data change — see [docs/MAPS.md](docs/MAPS.md).

---

## Three harnesses, one garden

| Harness | Reads from | What you get |
| --- | --- | --- |
| **OpenCode** | Local background service over its HTTP API | Sessions, active/pending states, tool + hint, tokens, cost, parent/child tree |
| **Claude Code** | `~/.claude/projects/<encoded-cwd>/*.jsonl` + subagent files | Root sessions + subagents, waiting/tool heuristics, model, tokens, cost |
| **Codex** | `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl` | Sessions, turn state, pending tool calls, tokens |

Real logo badges (OpenCode, Claude, Codex/OpenAI, DeepSeek, plus Demo and Generic) live in `assets/icons/harness/` as SVG + 160×160 PNGs and follow each agent onto its bubble, tooltip, job card, Crew row and project chip. Unknown or hostile harness values fall back to the generic robot.

- **Only recent, in-project sessions.** Adapters filter to the watched project root (nested subfolders included) and sessions touched in the last 20 minutes.
- **Stock agents just work.** OpenCode `build`/`plan`, Claude Code `claude`/`general-purpose`/`Explore`/`Plan`, Codex `codex`/`default`/`worker`/`explorer`, and custom marketplace names resolve to roles automatically; odd names land in **Helper** and invalid overrides are ignored.
- **One bridge, many projects.** Projects come from the watched root, config, folders you add, and adapter discovery inside your chosen discovery folders (`~/.config/agent-garden/settings.json`). Switching projects reloads that project's config, mods and map in place.
- **Bring your own CLI.** Implement `AgentSourceAdapter` in `src/adapters/`, register it in `src/adapters/index.ts`, and it works with every map, mod and UI feature — see [docs/ADAPTERS.md](docs/ADAPTERS.md).

---

## Make it yours

Save an `agent-garden.config.json` in the watched project:

```json
{
  "map": "moonpetal-market",
  "ambient": true,
  "roles": [
    { "match": "release-captain", "role": "keeper" },
    { "match": "my-custom-*", "role": "artisan" }
  ],
  "projects": ["../my-other-repo", "~/work/side-project"]
}
```

Available roles: `keeper`, `artisan`, `scout`, `painter`, `inspector`, `warden`, `gardener`, `scribe`, `starfarer`, `helper`. A `match` ending in `*` matches by prefix.

**Mods:** drop a folder with a `mod.json` into `./mods/` to add role rules and maps (raster background + stations, rest spots, light, walk/obstacle polygons, water, ambient particles). Mod maps appear in the gallery with a `Mod · <name>` ribbon; `./mods/example-role-pack/` is a working example. Full references: [docs/MODS.md](docs/MODS.md) · [docs/MAPS.md](docs/MAPS.md).

---

## Under the hood

PixiJS v8 + `pixi-viewport` render one WebGL canvas (shared textures, sprite-sheet frames, rig skinning skipped off-screen) under a React 19 + Tailwind v4 HUD. The bridge is plain Node 20 with no runtime dependencies, polling adapters on a 1-second tick and pushing changed snapshots over SSE. Ambient beds and Garden life are synthesized live with Web Audio. Maps, roles, adapters and security rules are covered by 16 Vitest suites; deeper design notes live in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [DESIGN.md](DESIGN.md).

**State and privacy.** Everything runs on `127.0.0.1`; the bridge writes only its own demo toggle, project list and settings under `~/.config/agent-garden/`. In the browser, your ambient mix, Garden life settings, music link + volume (including YouTube playlists), chosen map, ambient-particle toggle and onboarding state are stored in `localStorage` and restored on refresh. External requests happen only after you opt in: YouTube's IFrame API and oEmbed titles after you press play, or the official Spotify/Apple Music/SoundCloud/Deezer embed (or a direct audio URL) after you press **Load**. Report security issues privately via [SECURITY.md](SECURITY.md).

---

## Docs

- [docs/DEPLOY.md](docs/DEPLOY.md) — local, phone/LAN, tunnels, always-on, Docker, VPS, troubleshooting
- [docs/MAPS.md](docs/MAPS.md) — map manifest schema, stations, nav/obstacles/water/light, art pipeline
- [docs/MODS.md](docs/MODS.md) — mod folders, `mod.json`, custom roles and maps
- [docs/ADAPTERS.md](docs/ADAPTERS.md) — adapter contract and adding a harness
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — bridge, reducer, HTTP API, game internals
- [DESIGN.md](DESIGN.md) — visual system and components
- [CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md) · [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) · [CHANGELOG.md](CHANGELOG.md)
- [AGENTS.md](AGENTS.md) — guide for AI coding agents · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) — attributions

---

## Development

```bash
npm install
npm run dev          # bridge :4317 + Vite :5173 (open http://127.0.0.1:5173)
npm run build        # web bundle → dist/web, bridge → dist/node/cli.js
npm test             # 16 Vitest suites
npm run typecheck    # strict TypeScript
npm run smoke        # boot the built bridge in demo mode and check API/SSE/assets
```

Run `npm run typecheck`, `npm test`, `npm run build` and `npm run smoke` locally before opening a PR — there is no hosted CI. `npm run art` re-exports 4K map art and manifests (needs Python + Pillow); regenerating art with `tools/kie/` uses API keys from the environment and costs credits. Emoji and badge assets rebuild with `tools/emoji/build_emoji_sheet.py` and `node tools/emoji/build_badges.mjs`. Contributions are welcome — start with [CONTRIBUTING.md](CONTRIBUTING.md), use the issue/PR templates, and be kind per the [Code of Conduct](CODE_OF_CONDUCT.md).

---

## Roadmap

- [ ] Publish `agent-garden` to npm so `npx agent-garden` is a true one-liner
- [ ] More maps (a night market, a treehouse campus, a rainy harbor) and community map packs
- [ ] Garden growth: completed jobs bloom the flower beds and persist across restarts
- [ ] Optional write-back actions from the job card: approve permissions, send a nudge, stop a session
- [ ] A tiny map helper: paste an image, click your stations, export `map.json`

Shipped in v0.1.0: three read-only adapters, nine validated 4K maps, pixel-art sheets + rig fallback, real harness logos, one custom pixel emoji sheet, Garden radio across six providers, the seven-bed ambient mixer + Garden life, project switcher with discovery folders, universal macOS/Linux/Windows launchers, `--lan` phone mode, Docker, and the hardened local bridge.

<div align="center">

**If Agent Garden makes your agent sessions more fun, [⭐ star the repo](https://github.com/Xelson431/agent-garden) — it helps more people find it.**

<sub>Licensed under [MIT](LICENSE). Third-party attributions live in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).</sub>

Made for people who like watching their agents work almost as much as they like shipping. 🌻

</div>
