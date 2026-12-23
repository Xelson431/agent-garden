#!/usr/bin/env node
// Dev helper: runs the bridge (tsx) and the Vite dev server together.
// Vite proxies /api, /assets and /mods to the bridge on port 4317.
import { spawn } from 'node:child_process';
import { localBin, projectRoot } from './launch-utils.mjs';

const root = projectRoot(import.meta.url);
// Same env var vite.config.ts reads for its proxy target, so both sides stay on one port.
const bridgePort = process.env.AGENT_GARDEN_PORT || '4317';
const procs = [];
function run(bin, args, name) {
  // node <bin.js> directly: no shell, no npx, no .cmd shims, so children can be killed on every platform.
  const p = spawn(process.execPath, [bin, ...args], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  const tag = `[${name}] `;
  const pipe = (stream, out) => {
    let buf = '';
    stream.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop() ?? '';
      for (const line of lines) out.write(tag + line + '\n');
    });
  };
  pipe(p.stdout, process.stdout);
  pipe(p.stderr, process.stderr);
  p.on('error', (err) => {
    console.error(`${tag}failed to start: ${err.message}`);
    shutdown(1);
  });
  p.on('exit', (code) => {
    if (!shuttingDown) {
      console.log(`${tag}exited with code ${code}`);
      shutdown(code ?? 1);
    }
  });
  procs.push(p);
  return p;
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const p of procs) {
    try {
      p.kill('SIGTERM');
    } catch {
      // already gone
    }
  }
  setTimeout(() => process.exit(code), 250);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

try {
  run(localBin(root, 'tsx'), ['src/server/cli.ts', '--no-open', '--port', bridgePort], 'bridge');
  run(localBin(root, 'vite'), [], 'web');
} catch (err) {
  console.error(`agent-garden dev: ${err.message}. Run \`npm install\` first.`);
  process.exit(1);
}
