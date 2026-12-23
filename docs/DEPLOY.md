# Deploying Agent Garden

Agent Garden is a local **Node bridge** that reads your coding agents' state and serves the **web app** you watch in a browser. Nothing is hosted for you and there is no cloud service. Deploy it where your agents run, or tunnel to that machine.

Because the bridge is the product, static hosting (GitHub Pages, Netlify, Vercel static, S3…) cannot run it. There is no build artifact to upload — you run the bridge.

## Prerequisites

- **Node.js 20 or newer** ([nodejs.org](https://nodejs.org)); the repo ships `.nvmrc` at `20`.
- **git** to clone the repository.
- Optional: **Docker** (Option E), **Tailscale** or **cloudflared** (Option C), and launchd / systemd / pm2 / Task Scheduler for an always-on setup (Option D).

`start.sh`, `start.command` and `start.bat` check Node 20+, install dependencies only when `node_modules` is missing, then run `scripts/start.mjs`, which checks Node 20+ again and builds when `dist/` is missing. `npm start` runs `scripts/start.mjs` directly (run `npm install` once first). Either way you only need Node and git to begin. The POSIX launchers follow symlinks, `start.bat` is CRLF for `cmd`/PowerShell, `.gitattributes` keeps those line endings intact, and every launcher forwards flags verbatim.

## Option A: local (default)

```bash
git clone https://github.com/Xelson431/agent-garden.git
cd agent-garden
./start.sh                # macOS / Linux
```

- `start.sh` checks Node 20+, runs `npm install --no-audit --no-fund` if `node_modules` is missing, then `scripts/start.mjs` builds the project if `dist/` is missing and starts the bridge. Flags are forwarded: `./start.sh --demo`, `./start.sh --map moonpetal-market --port 4400`, `./start.sh --root ~/work/app`.
- macOS double-click: `start.command` (a symlink-safe wrapper around `./start.sh`). **Windows:** double-click `start.bat`, or run `.\start.bat` in PowerShell / `start.bat` in `cmd`; flags pass through (`start.bat --demo`). The live Windows `cmd.exe` branch is static/unit-verified (`tests/launch.test.mjs` covers the shared `npmRunInvocation` helpers) — please report rough edges if you run it on Windows. Any OS with Node: `npm install && npm start` (forward flags with `npm start -- --demo`).
- `scripts/start.mjs` relays `SIGINT`/`SIGTERM` to the bridge (a second Ctrl+C force-kills) and exits with the child's code; `scripts/dev.mjs` (`npm run dev`) runs the bridge and Vite together, resolving package bins directly so no shell or `.cmd` shim is needed.
- From another project folder, link once and run anywhere:

  ```bash
  cd agent-garden && npm link   # after a first ./start.sh or npm run build
  cd ~/work/app && agent-garden
  # or without linking:
  cd ~/work/app && node /path/to/agent-garden/dist/node/cli.js --root .
  ```

- Default bind is **http://127.0.0.1:4317** — this machine only. Useful flags: `--port <n>`, `--host <h>`, `--lan`, `--map <id>`, `--demo`, `--no-open`, `--open`, `--root <dir>`, `--config <file>`, `--verbose`, `--version`/`-v`, `--help`/`-h`. Flags that take a value never swallow the next flag (`--host --lan` still binds every interface).
- The terminal prints the URL, the watched project, the live source, the map count and, for any non-loopback bind, a `warning  no authentication or TLS…` block with trusted-network/tunnel guidance. An explicit non-wildcard LAN host also prints `network  bound to <host> — reachable by other devices that can route to it`. Press **Ctrl+C** to stop it.
- **Bridge-owned state** lives in `${XDG_CONFIG_HOME:-~/.config}/agent-garden/` (on macOS that is normally `~/.config/agent-garden/`):
  - `settings.json` — discovery folders (`scopeRoots`)
  - `projects.json` — manually added projects
- Project-level config is read from the watched project's `agent-garden.config.json` (or `.agent-garden.json`; `--config <file>` overrides). See `agent-garden.config.example.json` in the repo.
- The bridge is **read-only** toward OpenCode, Claude Code and Codex. It only writes the two files above and its own build output.

## Option B: phone on the same Wi-Fi

```bash
./start.sh --lan        # or: npm run lan
```

`--lan` is shorthand for `--host 0.0.0.0`. The bridge binds every interface, prints a clear `warning  no authentication or TLS…` block, and prints the localhost URL plus one `phone` line per non-internal IPv4 address:

```text
  http://localhost:4317
  phone   http://192.168.1.24:4317
  Open the phone URL on the same Wi-Fi (tap once to enable sound).
  warning  no authentication or TLS: anyone who can reach this port on your network can view sessions and folder paths and change settings/projects.
           Use it only on a trusted network, or put it behind an authenticated tunnel or reverse proxy.
```

Open the `phone` URL on a phone connected to the same Wi-Fi as the computer. Existing `--host 0.0.0.0` does the same; an explicit `--host` wins over `--lan`. Binding to a specific LAN IP (for example `--host 192.168.1.10`) prints the same no-auth warning plus a `network  bound to …` confirmation line.

- **Firewall:** macOS may show "Do you want the application `node` to accept incoming network connections?" — click **Allow**. On Linux, allow the port in `ufw` (for example `sudo ufw allow 4317/tcp`) or firewalld. On Windows, allow Node on private networks when prompted.
- **Finding your IP yourself:** macOS `ipconfig getifaddr en0` (Wi-Fi; try `en1` on older Macs), Linux `ip addr` or `hostname -I`, Windows `ipconfig` (IPv4 Address). Build the URL as `http://<that-ip>:4317` (or your `--port`).
- **On the phone:** tap anywhere on the page once to enable audio — browsers block sound until a user gesture; any tap starts the saved/default ambient mix. The onboarding dialog, folder browser, job-card bottom sheet, Crew and Chronicle drawers all work on small screens down to 360 px; drag to pan, pinch or scroll to zoom. Add to Home Screen works for a one-tap link.
- **Guest networks and AP isolation:** many guest Wi-Fi networks, hotel networks and some routers isolate clients from each other, so the phone can't reach the computer. A VPN active on either device can also block LAN access.
- **Security:** there is no login. Anyone on the same network can open the garden, call the `/api/*` routes (`POST /api/settings`, `/api/projects`, `/api/active-project`, `/api/demo`) and query the folder browser `GET /api/fs/dirs` (returns the absolute folder path, its parent and immediate non-hidden subdirectory names — never file contents). Project paths, session titles and tool hints are visible to anyone who opens the page. Requests are still checked by the Host/Origin guard (so random internet hostnames and cross-site form posts are rejected), but that is not authentication. Use `--lan` only on networks you trust, and stop the bridge with Ctrl+C when you're done. Do **not** forward port 4317 on your router to the public internet.
- **Docker + phone:** the container already listens on `0.0.0.0`; publish the host port on all interfaces (for example `"4317:4317"` in Compose) and open `http://<your-computer-LAN-ip>:4317`. The `phone` lines printed inside the container list the container's interfaces, not your computer's, so use the host IP.
- **Custom hostnames:** the Host guard accepts `localhost`/`*.localhost`, IP literals, the machine hostname, `*.local`, Tailscale `*.ts.net` and Cloudflare quick-tunnel `*.trycloudflare.com`. If you reach the bridge through a named tunnel, reverse proxy or custom domain, start it with `AGENT_GARDEN_ALLOWED_HOSTS=garden.example.com,.example.com npm start`; without that, requests with that hostname get 403.

## Option C: away from home (tunnel to your computer)

The bridge has no authentication or TLS. Never expose 4317 directly to the internet — use a private network, a tunnel with access control, or an SSH forward. The Host/Origin guard rejects foreign hostnames and cross-site writes, but it is not a login: keep tunnel access control in front of anything public.

### Tailscale

1. Install Tailscale on the computer running the bridge and on the phone/laptop you'll view it from, and sign in to the same tailnet.
2. Start the bridge reachable on the tailnet:
   - bind the Tailscale IP: `npm start -- --host 100.x.y.z` (find it with `tailscale ip -4`), or
   - bind all interfaces: `./start.sh --lan` (or use `tailscale serve`).
3. Open `http://<tailscale-ip>:4317` (or the machine's MagicDNS name `http://<machine-name>.<tailnet>.ts.net:4317` — `*.ts.net` is allowed by default) from any device on your tailnet. Bind warnings appear in the terminal, as with any non-loopback host.
4. If you'd rather not bind `0.0.0.0`, `tailscale serve` can publish the loopback port to your tailnet over HTTPS — run `tailscale serve --help` for the syntax in your Tailscale version (for example `tailscale serve --bg 4317`), leaving `./start.sh` bound to `127.0.0.1`. (`tailscale serve` proxies to localhost, so the Host header stays a localhost/ts.net name.)

### Cloudflare Tunnel

Quick tunnel (temporary hostname):

```bash
# keep ./start.sh running on http://localhost:4317 in another terminal
cloudflared tunnel --url http://localhost:4317
```

`cloudflared` prints a temporary public `https://<something>.trycloudflare.com` URL. `*.trycloudflare.com` is in the default Host allowlist, so the quick tunnel works without extra config. **That URL has no access control** — anyone who gets it can open the garden and the folder browser. For anything beyond a quick test, use a named Cloudflare Tunnel with [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/) in front of it, or put Tailscale in front instead. Don't leave a quick tunnel running.

Named tunnel or custom domain (`garden.example.com`): add the hostname to the Host allowlist before starting the bridge, then run `cloudflared` as usual:

```bash
AGENT_GARDEN_ALLOWED_HOSTS=garden.example.com,.example.com ./start.sh --no-open
cloudflared tunnel --url http://localhost:4317 --hostname garden.example.com
```

A leading dot (`.example.com`) matches that suffix and its subdomains; without a matching entry the bridge answers 403. Keep Cloudflare Access (or an equivalent) in front of any named tunnel — the allowlist only decides which hostnames may talk to the bridge, not who may use them.

### SSH local-forward

If you can SSH to the machine running the bridge:

```bash
# on the machine with Agent Garden
./start.sh --no-open

# on the device you want to watch from
ssh -L 4317:127.0.0.1:4317 you@your-machine
# then open http://127.0.0.1:4317 on that device
```

The bridge stays on loopback; SSH carries the connection. On a phone, an SSH app with local port forwarding works the same way.

## Option D: always-on

Run the bridge as a user service so it restarts with your machine or after a crash. Build first (`npm run build` or run `./start.sh` once), and use the full path to `node` (`which node` — with nvm, point at the versioned binary; nvm paths change when Node versions change).

### macOS LaunchAgent

Create `~/Library/LaunchAgents/com.agent-garden.plist` (replace `/path/to/node`, the repo path and the project root):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.agent-garden</string>
  <key>ProgramArguments</key>
  <array>
    <string>/path/to/node</string>
    <string>/Users/you/agent-garden/dist/node/cli.js</string>
    <string>--no-open</string>
    <string>--root</string>
    <string>/Users/you/work/app</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>/tmp/agent-garden.log</string>
  <key>StandardErrorPath</key><string>/tmp/agent-garden.err</string>
</dict>
</plist>
```

```bash
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/com.agent-garden.plist
# older macOS: launchctl load ~/Library/LaunchAgents/com.agent-garden.plist
# stop / unload: launchctl bootout "gui/$(id -u)" ~/Library/LaunchAgents/com.agent-garden.plist
```

### Linux systemd user service

Create `~/.config/systemd/user/agent-garden.service`:

```ini
[Unit]
Description=Agent Garden
After=network.target

[Service]
WorkingDirectory=/home/you/agent-garden
ExecStart=/usr/bin/node /home/you/agent-garden/dist/node/cli.js --no-open --root /home/you/work/app
Restart=on-failure
Environment=NODE_ENV=production

[Install]
WantedBy=default.target
```

```bash
systemctl --user daemon-reload
systemctl --user enable --now agent-garden
loginctl enable-linger "$USER"   # keep the user service running after logout and at boot
journalctl --user -u agent-garden -f   # logs
```

### pm2

```bash
npm install -g pm2
cd /home/you/agent-garden
pm2 start dist/node/cli.js --name agent-garden -- --no-open --root /home/you/work/app
pm2 save
pm2 startup
```

### Windows Task Scheduler

Create a Basic Task triggered **At log on** with the action **Start a program**:

- Program/script: `node` (or the full path, e.g. `C:\Program Files\nodejs\node.exe`)
- Add arguments: `C:\path\to\agent-garden\dist\node\cli.js --no-open --root C:\work\app`
- Start in: `C:\path\to\agent-garden`

Run `npm run build` once first (or keep `start.bat` on the desktop for manual launches).

## Option E: Docker and Compose

The repo ships a multi-stage `Dockerfile` (Node 20 alpine build → minimal runtime with `dist/`, `maps/`, `assets/`, `mods/`, running as the unprivileged `node` user on port 4317) and a `docker-compose.yml`.

> **Compose (recommended for a quick look):**
>
> ```bash
> docker compose up --build
> ```
>
> Compose builds the image, publishes the bridge on `127.0.0.1:4317` (host-local only), mounts the current folder as `/project:ro` and starts the bridge with `--root /project --demo`, so the garden opens with the scripted troupe. Edit `docker-compose.yml` to change the mount, flags or port.

> **Plain Docker:**
>
> ```bash
> docker build -t agent-garden .
> docker run --rm -p 127.0.0.1:4317:4317 agent-garden
> ```
>
> The image's default command is `node dist/node/cli.js --no-open --host 0.0.0.0 --port 4317` (watching `/app` inside the container). To show the demo troupe with your project mounted:
>
> ```bash
> docker run --rm -p 127.0.0.1:4317:4317 \
>   -v "$PWD":/project:ro agent-garden \
>   node dist/node/cli.js --no-open --host 0.0.0.0 --port 4317 --root /project --demo
> ```

### Live sessions inside Docker

A container cannot see your host's agent state unless you mount it. Claude Code and Codex are file-based; OpenCode is read over its local HTTP API.

- **Claude Code:** mount `~/.claude/projects` (or all of `~/.claude`) read-only at `/home/node/.claude/...`.
- **Codex:** mount `~/.codex/sessions` (or all of `~/.codex`) read-only at `/home/node/.codex/...`.
- **OpenCode:** the bridge calls the local OpenCode HTTP API using a URL and password. Set `AGENT_GARDEN_OPENCODE_URL` and `AGENT_GARDEN_OPENCODE_PASSWORD` (the password is in `~/.local/state/opencode/service.json` on the host). The URL must be reachable from **inside** the container: on Docker Desktop use `http://host.docker.internal:<port>`; on Linux add `extra_hosts: ["host.docker.internal:host-gateway"]` (or use `network_mode: host` with `--host 127.0.0.1`), and make sure OpenCode is listening where the container can reach it. `~/.local/share/opencode` can be mounted read-only as well if you want OpenCode's data visible in the container, but the adapter itself talks HTTP, not files.

Example `docker-compose.yml` edits for live sessions (drop the `--demo` flag):

```yaml
    volumes:
      - ./:/project:ro
      - ~/.claude/projects:/home/node/.claude/projects:ro
      - ~/.codex/sessions:/home/node/.codex/sessions:ro
    environment:
      - AGENT_GARDEN_OPENCODE_URL=http://host.docker.internal:4096
      - AGENT_GARDEN_OPENCODE_PASSWORD=replace-with-your-opencode-password
    extra_hosts:
      - "host.docker.internal:host-gateway"
    command: ["node", "dist/node/cli.js", "--no-open", "--host", "0.0.0.0", "--port", "4317", "--root", "/project"]
```

- Keep the host port bound to `127.0.0.1` unless you intend LAN access. For phone access, change the Compose port mapping to `"4317:4317"` (or `-p 4317:4317`) and open `http://<your-computer-LAN-ip>:4317` from the phone.
- The container's `phone` URLs are its own interfaces, not your computer's — use the host's LAN IP when opening the page.
- Mounts are read-only (`:ro`), matching the bridge's read-only contract.

## Option F: remote VPS or server

When your coding agents run on a remote server/VM, run Agent Garden there too:

```bash
git clone https://github.com/Xelson431/agent-garden.git
cd agent-garden
./start.sh --demo        # first run: installs and builds
# or: npm ci && npm run build
```

1. Set up an always-on service on the VPS (Option D: systemd user unit with `loginctl enable-linger`, or pm2), pointed at the project the agents work in (`--root /srv/app`). Keep the bridge bound to `127.0.0.1`.
2. Reach it from your laptop/phone over **Tailscale** (install on the VPS and your devices, then `http://<tailscale-ip>:4317` after binding the bridge to the tailnet IP or using `tailscale serve`) or an **SSH tunnel** (`ssh -L 4317:127.0.0.1:4317 user@vps`).
3. If agents run on the VPS but you run the bridge locally, forward the harness state instead: SSH-tunnel the OpenCode HTTP API and set `AGENT_GARDEN_OPENCODE_URL`/`AGENT_GARDEN_OPENCODE_PASSWORD`, or sync/read `~/.claude` and `~/.codex` with the `AGENT_GARDEN_CLAUDE_DIR`/`AGENT_GARDEN_CODEX_DIR` overrides.

Nothing is hosted for you and nothing deploys automatically: build and verify everything locally (`npm run typecheck`, `npm test`, `npm run build`, `npm run smoke`).

## Troubleshooting

**Port already in use.** If no port was configured (`--port` or `port` in `agent-garden.config.json`), the bridge tries the next 11 ports automatically. If you set a port explicitly and it is busy, it exits with `port <n> is already in use` — pick another with `--port <n>`.

**No agents in the garden.** Start a session in the project the bridge is watching, or press **Demo** (`--demo`, `?demo=1`) to see the scripted troupe. Only sessions inside the watched root and active or touched in the last 20 minutes appear. Check the `source` line printed by the bridge: OpenCode needs its local service running, Claude Code needs `~/.claude`, Codex needs `~/.codex`. Pass `--root <dir>` if the bridge is watching the wrong folder.

**Phone can't connect.** Confirm `--lan` (or `--host 0.0.0.0`) and that the URL uses `http://`, not `https://`. Phone and computer must be on the same non-guest network, with AP/client isolation off, no VPN in the way, and the firewall allowing Node on the port (`sudo ufw allow 4317/tcp` on Linux; Allow the macOS prompt). Verify the IP with `ipconfig getifaddr en0` / `ip addr` / `ipconfig`. If you're using Docker, use the host's LAN IP, not the container's.

**403 Forbidden or 415.** The Host/Origin guard rejected the request. Use `http://localhost:4317`, `http://127.0.0.1:4317`, a LAN IP or one of the default tunnel suffixes (`*.ts.net`, `*.trycloudflare.com`), or set `AGENT_GARDEN_ALLOWED_HOSTS=your.host,.yourdomain.com` before starting the bridge for custom hostnames. API writes must send `Content-Type: application/json` (for example `curl -H 'Content-Type: application/json' -d '{"enabled":true}' http://127.0.0.1:4317/api/demo`); plain form/text POSTs get 415.

**Windows launcher rough edges.** Run `start.bat` from `cmd` or `.\start.bat` from PowerShell; it checks `where node`, verifies Node 20+, installs dependencies only when `node_modules\` is missing, then hands off to `node scripts\start.mjs %*`. The shared helpers and Windows `npm` invocation are unit-tested (`tests/launch.test.mjs`), and `start.bat` itself is static-verified (CRLF, batch syntax) rather than exercised on a live Windows runner — report anything that misbehaves on Windows.

**Blank page or old UI after `git pull`.** The launchers only build when `dist/` is missing — after pulling updates run `npm run build` (or `npm run dev`), then hard-refresh the browser.

**No sound.** Browsers only start audio after a user gesture: click, tap or press any key anywhere on the page (or press **Start** in the ambient mixer). After a reload the mixer shows your saved settings and starts playing on the first gesture — no toggling needed; if the browser suspends audio, the banner returns and the next click resumes it. Garden radio loads YouTube only after you save a link and press play; Spotify, Apple Music, SoundCloud, Deezer and direct audio load only after you press **Load**, and stay unloaded after a reload until you press **Load** again. Saved links, YouTube playlist choices, volume, ambient mix and map are stored locally in `localStorage`.

**Config, mod or map changes not showing.** Restart the bridge (or switch away and back in the project switcher, which reloads the project's config and map/mod registry). Map and mod edits are read at load time.

**Onboarding won't appear again.** It opens only when no discovery folders are set (`settings.json`) and you haven't skipped it. Clear `localStorage['agent-garden:onboarding-skipped']` in the browser and remove the scope folders in the Projects panel, or reopen setup from the top-bar **Project** pill.

**The garden looks stale or a mod map is missing.** Check the bridge terminal for skipped-mod warnings — mod manifests are validated and duplicate map ids are skipped. Builtin map ids are listed in [MAPS.md](MAPS.md) and in the gallery.

**Docker container sees no sessions.** Mount the project and the harness directories (Option E), drop `--demo` from the container command, and for OpenCode pass `AGENT_GARDEN_OPENCODE_URL`/`AGENT_GARDEN_OPENCODE_PASSWORD` reachable from inside the container.

**Node version error.** Install Node 20 or newer (`node -v`); `.nvmrc` pins `20`. With nvm: `nvm install && nvm use`, then rerun `./start.sh`.

**`start.command` won't open on macOS.** Right-click → **Open** once to approve it, or run `./start.sh` in Terminal. If the executable bit was lost, `chmod +x start.sh start.command`.

## Security notes

- The default is loopback-only (`127.0.0.1`). Leave it there unless you need LAN, tunnel or container access.
- `--lan` / `--host 0.0.0.0` removes that boundary: there is no authentication or TLS, the bridge prints a warning, and every `/api/*` route — including project/settings writes and demo toggling — plus the folder browser is reachable from the network. Use trusted networks only.
- Request hardening is always on: Host allowlist (+ `AGENT_GARDEN_ALLOWED_HOSTS`), Origin checks for `/api/*` and writes when an Origin header is present, JSON-only writes (`Content-Type: application/json`, 415 otherwise), 16 KB body cap, anti-framing/no-referrer/nosniff headers, and mod assets served only as raster images or JSON via realpath containment. These reduce cross-site/DNS-rebinding and mod-content risks — they are not a substitute for authentication or a trusted tunnel.
- Remote access belongs behind Tailscale, Cloudflare Access or an SSH tunnel. Add custom tunnel hostnames through `AGENT_GARDEN_ALLOWED_HOSTS` only when an authenticating layer sits in front. Never port-forward 4317 to the public internet.
- The bridge is read-only toward OpenCode, Claude Code and Codex; the browser makes no external requests until you opt into Garden radio (YouTube's player after you press play, or a provider embed / direct audio after you press **Load**). See [SECURITY.md](../SECURITY.md) for the full security model and how to report a vulnerability privately.
