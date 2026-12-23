import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { packageRoot } from './config';
import { ProjectHub } from './projects';
import { createGardenServer } from './http';
import { effectiveHost, isLoopbackHost, isWildcardHost, lanUrls, parseArgs } from './cliArgs';

const HELP = `agent-garden — a living pixel-art diorama for your coding agents

USAGE
  agent-garden [options]          (run it from the root of the project you want to watch)

OPTIONS
  --port <n>        Port for the local web UI (default 4317)
  --host <h>        Interface to bind (default 127.0.0.1; use 0.0.0.0 to peek from your phone)
  --lan             Shorthand for --host 0.0.0.0: bind all interfaces and print phone URLs
                    (an explicit --host wins if both are given)
  --map <id>        Default map preset (9 built-in maps, e.g. garden-square, lantern-works,
                    moonpetal-market, tidewater-pier, frostpeak-observatory; or a mod map)
  --demo            Force demo mode (scripted agents, no OpenCode needed)
  --no-open         Do not open the browser automatically
  --open            Open the browser automatically
  --root <dir>      Watch another project directory instead of the current one
  --config <file>   Path to agent-garden.config.json
  --verbose         Log request and adapter details
  --version         Print version
  --help            Show this help

EXAMPLES
  cd agent-garden && ./start.sh             # watch this repo and open the browser
  cd my-app && node ../agent-garden/dist/node/cli.js
  node dist/node/cli.js --demo
  ./start.sh --lan
  node dist/node/cli.js --map moonpetal-market --port 4400
`;

function readVersion(): string {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(packageRoot(), 'package.json'), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function color(enabled: boolean, code: string, text: string): string {
  return enabled ? `\x1b[${code}m${text}\x1b[0m` : text;
}

function listen(server: ReturnType<typeof createGardenServer>, host: string, port: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      const addr = server.address() as AddressInfo | null;
      resolve(addr && typeof addr === 'object' ? addr.port : port);
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

function openBrowser(url: string) {
  try {
    const win = process.platform === 'win32';
    const cmd = process.platform === 'darwin' ? 'open' : win ? process.env.ComSpec || 'cmd.exe' : 'xdg-open';
    const cmdArgs = win ? ['/c', 'start', '', url] : [url];
    const child = spawn(cmd, cmdArgs, { detached: true, stdio: 'ignore' });
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // opening the browser is a convenience, never an error
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const version = readVersion();
  if (args.help) {
    console.log(HELP);
    return;
  }
  if (args.version) {
    console.log(version);
    return;
  }

  const requestedRoot = path.resolve(args.root ?? process.cwd());
  if (!fs.existsSync(requestedRoot)) {
    console.error(`agent-garden: directory not found: ${requestedRoot}`);
    process.exit(1);
  }

  const hub = new ProjectHub({
    initialRoot: requestedRoot,
    demoForced: Boolean(args.demo),
    configPath: args.configPath,
    initialMap: args.map,
  });
  const config = hub.state.config;
  const registry = hub.state.registry;
  const engine = hub.engine;
  const pkgRoot = packageRoot();
  const webDir = path.join(pkgRoot, 'dist', 'web');

  await engine.start();

  const server = createGardenServer({
    hub,
    webDir,
    pkgRoot,
    name: 'agent-garden',
    version,
    verbose: args.verbose,
  });

  const explicitPort = args.port !== undefined || config.port !== undefined;
  const host = effectiveHost(args, config.host);
  let port = args.port ?? config.port ?? 4317;
  let boundPort: number | null = null;
  for (let attempt = 0; attempt < 12 && boundPort === null; attempt++) {
    try {
      boundPort = await listen(server, host, port);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code === 'EADDRINUSE' && !explicitPort) {
        port += 1;
        continue;
      }
      if (code === 'EADDRINUSE') {
        console.error(`agent-garden: port ${port} is already in use. Pick another with --port <n>.`);
      } else if (code === 'EACCES') {
        console.error(`agent-garden: permission denied binding ${host}:${port}.`);
      } else {
        console.error(`agent-garden: failed to start server: ${(err as Error).message}`);
      }
      engine.stop();
      process.exit(1);
    }
  }
  if (boundPort === null) {
    console.error('agent-garden: could not find a free port.');
    engine.stop();
    process.exit(1);
  }

  const wildcard = isWildcardHost(host);
  const exposed = !isLoopbackHost(host);
  const urlHost = wildcard ? 'localhost' : host;
  const url = `http://${urlHost}:${boundPort}`;
  const phoneUrls = wildcard ? lanUrls(os.networkInterfaces(), boundPort) : [];
  const tty = process.stdout.isTTY;
  const snap = engine.getSnapshot();
  const sourceLine = engine.demoMode
    ? color(Boolean(tty), '33', 'demo mode (scripted agents)')
    : snap.source.connected
      ? color(Boolean(tty), '32', `${snap.source.label} ${snap.source.version ?? ''} connected`.replace(/\s+/g, ' '))
      : color(Boolean(tty), '33', snap.source.note || `${snap.source.label} not connected`);

  const lines = [
    '',
    `  ${color(Boolean(tty), '32', '🌱 Agent Garden')} ${color(Boolean(tty), '2', `v${version}`)}  watching ${color(Boolean(tty), '1', config.projectName)}`,
    `  ${color(Boolean(tty), '36', url)}`,
    ...phoneUrls.map((phoneUrl) => `  ${color(Boolean(tty), '2', 'phone   ')} ${color(Boolean(tty), '36', phoneUrl)}`),
    ...(phoneUrls.length
      ? [`  ${color(Boolean(tty), '2', 'Open the phone URL on the same Wi-Fi (tap once to enable sound).')}`]
      : []),
    ...(!exposed || wildcard
      ? []
      : [`  ${color(Boolean(tty), '2', 'network ')}  bound to ${host} — reachable by other devices that can route to it`]),
    ...(exposed
      ? [
          `  ${color(Boolean(tty), '33', 'warning')}  no authentication or TLS: anyone who can reach this port on your network can view sessions and folder paths and change settings/projects.`,
          `           Use it only on a trusted network, or put it behind an authenticated tunnel or reverse proxy.`,
        ]
      : []),
    `  ${color(Boolean(tty), '2', 'project')}  ${config.projectRoot}`,
    `  ${color(Boolean(tty), '2', 'source ')}  ${sourceLine}`,
    `  ${color(Boolean(tty), '2', 'maps   ')}  ${registry.maps.length} presets${registry.mods.length ? ` · ${registry.mods.length} mod${registry.mods.length === 1 ? '' : 's'}` : ''}  (${color(Boolean(tty), '1', snap.project.name)})`,
    `  ${color(Boolean(tty), '2', 'Press Ctrl+C to close the garden.')}`,
    '',
  ];
  console.log(lines.join('\n'));

  const shouldOpen = !args.noOpen && (args.open === true || (config.open !== false && tty && !process.env.AGENT_GARDEN_NO_OPEN));
  if (shouldOpen) openBrowser(url);

  const shutdown = (code = 0) => {
    engine.stop();
    server.close(() => process.exit(code));
    setTimeout(() => process.exit(code), 400).unref();
  };
  // Before binding, listen() owns the 'error' listener (so EADDRINUSE can retry). Once bound, keep one
  // permanently: an accept error (EMFILE, EACCES, ...) would otherwise be an uncaught 'error' event.
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`agent-garden: server error${err.code ? ` (${err.code})` : ''}: ${err.message}`);
    if (!server.listening) shutdown(1);
  });
  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));
}

main().catch((err) => {
  console.error(`agent-garden: ${(err as Error).message}`);
  process.exit(1);
});
