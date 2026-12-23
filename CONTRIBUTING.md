# Contributing to Agent Garden

Thanks for wanting to make the garden bigger! This project is small on purpose: a Node bridge, a shared reducer, an adapter per CLI, and a PixiJS + React front end. You can read all of `src/` in an afternoon.

## Ground rules

- **Be kind and specific, and follow the [Code of Conduct](CODE_OF_CONDUCT.md).** Issues and PRs should describe the behavior you saw, what you expected, and how to reproduce it (map id, mode, browser/OS, bridge version). Use the issue forms if you can.
- **Read-only to agent sources.** No code path may write to OpenCode, Claude Code, Codex (or any future CLI). If a feature needs write-back (e.g. approving permissions from the card), open an issue first — it needs a dedicated permission model.
- **Privacy:** tool hints are short snippets shown locally. Don't add features that upload data or add telemetry.
- **Keep it local:** no CDN assets, no external font/script/API/icon calls from the web app, and no bundled audio files — ambient sounds and Garden life cues are synthesized with the Web Audio API. Garden radio is the only opt-in exception: YouTube's `youtube.com/iframe_api` loads only after the user saves a link and presses play (and its public `oembed` endpoint only for playlist track titles once playing); Spotify / Apple Music / SoundCloud / Deezer official embed iframes, or a native `<audio>` element for direct audio links, mount only after the user presses **Load** on a saved link. Nothing external may load before that. Icons live in this repo — the hand-drawn pixel emoji sheet (`tools/emoji/build_emoji_sheet.py`) and local harness badge SVGs/PNGs (`tools/emoji/build_badges.mjs`) — never add a runtime icon font or remote icon set. Third-party material and its attribution belong in `THIRD_PARTY_NOTICES.md`.
- **Keep the bridge guarded.** Any new route or static path must stay behind the Host/Origin/Content-Type checks in `src/server/httpGuard.ts` and `src/server/http.ts`; mod assets stay raster images or JSON inside the mod's real folder. Non-loopback binds must keep printing the no-auth/TLS warning, and `--lan`/`--host` must never become the default.

## Development setup

```bash
npm install
npm run dev        # bridge :4317 + vite :5173
npm test           # vitest, 16 suites: roles, reducer, maps, mapsNav, nav, rig, crowd, projects, youtube/providers, ambient audio, agent sounds, harness badges/emoji sheet, HTTP guard, adapter caches, launch helpers, CLI args
npm run typecheck
npm run build && npm run smoke
```

Quick checks for the launch paths before opening a PR:

```bash
./start.sh --demo          # checks Node 20+, installs deps, builds, starts the bridge
start.command              # macOS double-click wrapper (same as ./start.sh)
start.bat --demo           # Windows (cmd or PowerShell .\start.bat); helpers unit-tested, batch static-verified — test on Windows if you can
npm start -- --demo        # cross-platform launcher (auto-builds when dist/ is missing)
npm run lan                # binds 0.0.0.0 and prints a `phone http://<ip>:4317` URL (plus the no-auth warning)
docker compose up --build  # optional: container run with the demo troupe
```

Validation stays local: run `npm run typecheck`, `npm test`, `npm run build` and `npm run smoke` before pushing.

To see the garden populated without running agents, press **Demo** in the app or open `/?demo=1`. To re-export backgrounds (3840×2160 WebP + 640×360 thumbnails) and rebuild map manifests: `npm run art` (needs `python3` + `pip install pillow`). The pixel-art emoji sheet rebuilds with `python3 tools/emoji/build_emoji_sheet.py` (`--preview DIR` writes contact sheets); harness badge PNGs rebuild from their committed SVGs with `node tools/emoji/build_badges.mjs` (needs Playwright/Chromium). Regenerating art with the generators in `tools/kie/` is optional and needs API keys (it costs credits): `tools/kie/generate.py` (full-bleed map backgrounds), `tools/kie/generate_characters.py` (role sprites, finalized by `finalize_chars.py`), and `tools/kie/generate_sheets.py` (image-to-image animation sheets, ~5 credits per 1.5K sheet). New map backgrounds get upscaled to ~4K by `tools/kie/upscale_maps.py` (client id from `UPSCALER_CLIENT_ID`, free quota is small) into `raw-upscaled/`; `finalize.py` falls back to resizing `raw/` itself if no upscale exists. After generating sheets, run `python3 tools/kie/finalize_sheets.py --all` to key, segment, palette-quantize and write `assets/sprites/sheets/` (frames + `index.json`) and previews. Deployment, launcher and `--lan` behavior is documented in [docs/DEPLOY.md](docs/DEPLOY.md).

## What makes a great PR

1. **Small and focused.** One concern per PR — a bug fix, a role, an adapter, a map. Avoid drive-by refactors.
2. **Tests for logic.** Reducer and role logic are pure and tested in `tests/`. Adapter parsing helpers should get fixtures. UI tweaks need a before/after screenshot in the PR description (desktop + phone width if relevant).
3. **Docs stay true.** New adapter → `docs/ADAPTERS.md`; mod/role behavior → `docs/MODS.md` + `README.md`; map/new role → `docs/MAPS.md`; launcher/CLI/deployment changes → `docs/DEPLOY.md`; visual system changes → `DESIGN.md`.
4. **Design language.** Follow `DESIGN.md` (fonts, tokens, panels, states, motion, accessibility). Add classes in `src/web/styles.css` instead of inline styles where practical; every interactive element needs hover/focus-visible/active/disabled states.
5. **Type-safe.** Strict TypeScript; avoid `any`. Run `npm run typecheck`.

## Good first issues

- **Add another adapter** (Gemini CLI, Aider, Cursor…) behind `AgentSourceAdapter` — OpenCode, Claude Code and Codex are the reference implementations (see `docs/ADAPTERS.md`).
- **Add a map preset**: write the full-bleed background prompt in `tools/kie/generate.py` (no sky, horizon or floating island), upscale it with `tools/kie/upscale_maps.py`, add an entry (copy, stations, rest, ambient, light, walk, obstacles, water) to `tools/kie/maps_meta.py`, run `npm run art`, then add its id to `tests/mapsNav.test.ts` (anchors on walkable art, outside obstacles, connected to the kiosk), or author one as a mod with your own raster artwork.
- **Add a role** (e.g. a `councillor` or `librarian` archetype): `RoleProfile` + rule in `src/shared/roles.ts`, a transparent `<role>.png` sprite in `assets/sprites/`, an animation sheet in `assets/sprites/sheets/` (`tools/kie/generate_sheets.py` + `finalize_sheets.py`; roles without a complete sheet fall back to the rig), rig landmarks in `src/web/game/rigs.ts`, a work loop in `src/web/game/rig.ts`, a work style in `world.ts`, a signature icon in the emoji sheet, and tests in `tests/roles.test.ts` + `tests/rig.test.ts`.
- **Draw an emoji or harness badge**: redraw icons in `tools/emoji/build_emoji_sheet.py` and regenerate the one sheet; update a harness glyph SVG in `assets/icons/harness/` and re-render its badge PNG with `node tools/emoji/build_badges.mjs` (Playwright/Chromium).
- **Tune rig animation presets** (the fallback renderer): `src/web/game/rig.ts` (`poseWalk`, `poseWork`, `poseNap`, `poseCheer`) and landmarks in `rigs.ts`; check closeups with `window.__agentGarden.rigPose(id)`.
- **Tune crowd steering** or the water/ambient look: `src/web/game/crowd.ts` (`walkerSteering`, `resolveOverlaps`, `pickFreeSlot`; pure, tested in `tests/crowd.test.ts`), `world.ts` steering/slot constants, and map `water`/`ambient` recipes in `tools/kie/maps_meta.py`.
- **Better tool icon mapping** for tool names from other CLIs in `src/web/game/sprites.ts` (`emojiForTool`).
- **Docs and community**: screenshots or a write-up of your own mod maps, a "maps I built" showcase in Discussions, or a deployment recipe for your OS.
- **Test the launch paths**: try `./start.sh --demo`, `npm start -- --demo`, `npm run lan`, `start.bat --demo` on Windows and `docker compose up --build` on your platform and report rough edges.

## Reporting bugs

Open an issue with the [bug report form](https://github.com/Xelson431/agent-garden/issues/new/choose) if you can: Agent Garden version (`--version`), Node version, OS/browser, map id, whether it happened in live or demo mode, what you expected, what happened, and any console/bridge output. Screenshots of the map are gold for layout/anchor bugs. **Security problems** should be reported privately as described in [SECURITY.md](SECURITY.md), never in a public issue.

## Commit & code style

- Conventional-ish commit messages (`feat: …`, `fix: …`, `docs: …`, `art: …`).
- Run `npm run typecheck && npm test` before pushing.
- No new runtime dependencies without a short note in the PR about why the standard library or an existing dependency can't do it.

By contributing you agree your contributions are licensed under the [MIT License](LICENSE).
