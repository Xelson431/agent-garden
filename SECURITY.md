# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | ✅ Security fixes |
| < 0.1 | ❌ |

Agent Garden is pre-1.0; only the latest `0.1.x` release receives fixes.

## Reporting a vulnerability

**Please do not open public issues or pull requests for security problems.**

Report vulnerabilities privately through GitHub: open the repository's
[Security tab](https://github.com/Xelson431/agent-garden/security) and click
**Report a vulnerability** (direct link:
[github.com/Xelson431/agent-garden/security/advisories/new](https://github.com/Xelson431/agent-garden/security/advisories/new)).
If private reporting is unavailable to you, contact
[@Xelson431](https://github.com/Xelson431) on GitHub to arrange a private
channel before sharing details.

Please include:

- affected version (`agent-garden --version`) or commit,
- Node version and OS,
- the bridge flags you ran with (`--host`, `--lan`, `--port`, …),
- steps to reproduce or a proof of concept,
- the impact you believe it has.

**What to expect:** an acknowledgment within a few days, an initial assessment
after that, and an update when a fix ships or a decision is made. This is a
small volunteer project with no bounty program, so timelines are best-effort.
Please allow a reasonable window for a patch before public disclosure; we will
credit you in the advisory unless you prefer otherwise.

## Security model

Agent Garden is a local bridge plus web UI meant to run on your own machine
against your own agent sessions:

- **Request guards.** Every request passes the Host allowlist in `src/server/httpGuard.ts`: `localhost`/`*.localhost`, IP literals, the machine hostname, `*.local`, Tailscale `*.ts.net`, Cloudflare quick tunnels `*.trycloudflare.com`, and comma-separated `AGENT_GARDEN_ALLOWED_HOSTS` extras (a leading-dot entry matches that suffix and its subdomains). `/api/*` requests and write requests that carry an `Origin` header must come from an allowed host (foreign origins get 403); custom tunnel or reverse-proxy hostnames must be listed in `AGENT_GARDEN_ALLOWED_HOSTS`. Every write must send `Content-Type: application/json` (other types get 415), and JSON bodies are capped at 16 KB. Every response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'` and `Referrer-Policy: no-referrer`. The Host/Origin guard blocks DNS-rebinding reads and simple cross-site form posts; it is not authentication.
- **Loopback by default.** The bridge binds `127.0.0.1` (default port 4317) and
  has no login. State, project lists and settings are reachable only from your
  machine unless you opt out.
- **`--lan` / `--host 0.0.0.0` removes that boundary.** Any non-loopback bind
  prints a clear no-auth/TLS warning and exposes the UI, every `/api/*` route
  (including `POST /api/settings`, `POST /api/projects`,
  `POST /api/active-project` and `POST /api/demo`) and the folder browser
  (`GET /api/fs/dirs?path=`) to devices that can reach that interface. There is
  no authentication or TLS by design: use `--lan` only on a network you trust
  and never expose the port directly to the public internet — put it behind an
  authenticating tunnel or reverse proxy if you need remote access.
- **Read-only toward agent tools.** Adapters only read local session files and
  read-only API state from OpenCode, Claude Code and Codex. The bridge writes
  only its own state (demo toggle, manual project list, discovery-scope
  settings under `~/.config/agent-garden/`) and the built web bundle it serves.
- **Nothing leaves your machine.** There is no telemetry or analytics. Session
  titles, tool hints, models, token/cost figures and project paths are sent
  only to the browser connected to your bridge.
- **Opt-in external requests in Garden radio.** The web app makes no external
  requests until you save a music link in Garden radio and press play (or
  **Load** for non-YouTube sources). YouTube playback then loads
  `youtube.com/iframe_api` and, once playing, YouTube's public `oembed` endpoint
  for playlist track titles; Spotify, Apple Music, SoundCloud and Deezer load
  only their official embed iframes after you press **Load**, and direct audio
  URLs load that audio file in a native `<audio>` element after you press
  **Load** — those providers' own privacy policies apply to their players.
  Saved non-YouTube sources stay unloaded after a reload until you press
  **Load** again. Ambient sounds and Garden life cues are synthesized
  in-browser with the Web Audio API.
- **The folder browser is a local directory listing.** `GET /api/fs/dirs`
  returns the absolute path, parent and immediate, non-hidden subdirectory
  names/absolute paths of any readable directory you ask for (symlinked
  directories are followed; file contents are never returned). It is protected
  by the Host/Origin guards and runs with the permissions of the user running
  the bridge.
- **Mods are sandboxed to raster images and JSON.** Mod map backgrounds must be
  raster images (`.png/.jpg/.jpeg/.webp/.gif/.avif`) whose realpath stays inside
  the mod folder. `GET /mods/<mod>/<file>` serves only those raster extensions
  and `.json`, with `realpath` containment inside the loaded mod folder;
  traversal, symlink escapes, HTML, JavaScript and SVG are rejected with 404.

## Out of scope

- Attacks that require a malicious process, a compromised browser extension, or
  another user account already running on the same machine — the bridge runs
  with your user's permissions and trusts local callers.
- Anyone reading your agent session files directly from your home folder.
- Denial of service, resource exhaustion or destructive API calls against your
  own local bridge.
- Vulnerabilities in OpenCode, Claude Code, Codex, YouTube, Spotify, Apple
  Music, SoundCloud, Deezer or other upstream tools — please report those to
  their maintainers.
- Deployments reachable from untrusted networks without an authenticating
  proxy or tunnel (see `--lan` above), or custom tunnel/proxy hostnames added to
  `AGENT_GARDEN_ALLOWED_HOSTS` without authentication in front of them.
- Issues on unsupported Node versions (Agent Garden requires Node ≥ 20).
