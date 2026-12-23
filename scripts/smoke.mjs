#!/usr/bin/env node
// End-to-end smoke test: boots the built bridge in demo mode, checks the API,
// SSE stream, static assets and mode toggling. Run `npm run build` first.
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cli = path.join(root, 'dist', 'node', 'cli.js');
const port = Number(process.env.SMOKE_PORT || 4399);
const base = `http://127.0.0.1:${port}`;

if (!fs.existsSync(cli)) {
  console.error('dist/node/cli.js missing — run `npm run build` first.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitState(predicate, timeoutMs = 3500) {
  const until = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < until) {
    last = await (await fetch(`${base}/api/state`)).json();
    if (predicate(last)) return last;
    await sleep(120);
  }
  return last;
}
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failed++;
    console.error(`  ✗ ${name} ${extra}`);
  }
}

const child = spawn(process.execPath, [cli, '--demo', '--no-open', '--port', String(port), '--root', root], {
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
});
let childLog = '';
child.stdout.on('data', (d) => (childLog += d));
child.stderr.on('data', (d) => (childLog += d));

let exited = false;
child.on('exit', () => (exited = true));

try {
  let up = false;
  for (let i = 0; i < 40; i++) {
    if (exited) break;
    try {
      const r = await fetch(`${base}/api/health`);
      if (r.ok) {
        up = true;
        break;
      }
    } catch {
      // keep waiting
    }
    await sleep(150);
  }
  if (!up) throw new Error(`server did not start:\n${childLog}`);

  console.log('smoke: API');
  const health = await (await fetch(`${base}/api/health`)).json();
  check('health ok', health.ok === true);
  check('project name resolved', health.project?.name === 'agent-garden', JSON.stringify(health.project));
  check('nine bundled maps', health.maps?.length >= 9, JSON.stringify(health.maps));
  check('demo flag is on', health.source?.id === 'demo');

  const maps = await (await fetch(`${base}/api/maps`)).json();
  check('maps manifest list', maps.data?.length >= 9);
  const garden = await (await fetch(`${base}/api/maps/garden-square`)).json();
  check('garden-square has kiosk + stations', garden.stations?.some((s) => s.kind === 'kiosk') && garden.stations.length >= 5);
  check('unknown map returns 404', (await fetch(`${base}/api/maps/nope`)).status === 404);

  const s1 = await (await fetch(`${base}/api/state`)).json();
  check('state is demo mode', s1.mode === 'demo');
  check('keeper session exists', s1.sessions?.some((s) => s.isRoot && s.role === 'keeper'));
  await sleep(2600);
  const s2 = await (await fetch(`${base}/api/state`)).json();
  check('demo child spawns and walks', s2.sessions?.some((s) => !s.isRoot), `sessions=${s2.sessions?.length}`);
  check('events are chronicled', s2.events?.length > 0, `events=${s2.events?.length}`);

  // SSE stream delivers a snapshot immediately
  console.log('smoke: streaming + static');
  const ctrl = new AbortController();
  const streamRes = await fetch(`${base}/api/stream`, { signal: ctrl.signal });
  check('stream content-type', (streamRes.headers.get('content-type') || '').includes('text/event-stream'));
  const reader = streamRes.body.getReader();
  const { value } = await reader.read();
  const firstChunk = new TextDecoder().decode(value);
  check('stream sends snapshot event', firstChunk.includes('event: snapshot') && firstChunk.includes('"project"'));
  ctrl.abort();

  const html = await (await fetch(`${base}/`)).text();
  check('index.html served', html.includes('Agent Garden') && html.includes('/app/'));
  const bg = await fetch(`${base}/assets/maps/garden-square.webp`);
  check('map background served', bg.status === 200 && bg.headers.get('content-type') === 'image/webp');
  const thumb = await fetch(`${base}/assets/maps/thumb/garden-square.jpg`);
  const projectsRes = await fetch(`${base}/api/projects`);
  const projectsBody = await projectsRes.json();
  check('projects endpoint lists watched project', projectsRes.status === 200 && projectsBody.activeId === projectsBody.projects?.find((p) => p.isActive)?.id, JSON.stringify(projectsBody).slice(0, 120));
  const manifest = await (await fetch(`${base}/api/maps/garden-square`)).json();
  check('map manifest has light + walkable nav', Array.isArray(manifest.light) && manifest.light.length === 2 && (manifest.nav?.walk?.length ?? 0) > 0);
  const sprite = await fetch(`${base}/assets/sprites/artisan.png`);
  check('role sprite asset served', sprite.status === 200 && (sprite.headers.get('content-type') || '').includes('image/png'));
  check('map thumbnail served', thumb.status === 200);
  const mod = await fetch(`${base}/mods/example-role-pack/mod.json`);
  check('mod asset served', mod.status === 200);
  const traversal = await fetch(`${base}/assets/..%2f..%2fpackage.json`);
  check('path traversal blocked', traversal.status === 404 || traversal.status === 403);
  const noApi = await fetch(`${base}/api/unknown`);
  check('unknown API is JSON 404', noApi.status === 404 && (noApi.headers.get('content-type') || '').includes('json'));

  console.log('smoke: demo toggle');
  const off = await fetch(`${base}/api/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: false }) });
  check('POST /api/demo false accepted', off.status === 200);
  const live = await waitState((s) => s.mode === 'live');
  check('back to live mode', live.mode === 'live', `mode=${live.mode}`);
  check('live mode still answers (multi-harness)', live.source?.id === 'live', `source=${JSON.stringify(live.source)}`);
  const badBody = await fetch(`${base}/api/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'not json' });
  check('bad body rejected with 400', badBody.status === 400);
  await fetch(`${base}/api/demo`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: true }) });
  const demoAgain = await waitState((s) => s.mode === 'demo');
  check('demo can be switched back on', demoAgain.mode === 'demo');
} catch (err) {
  failed++;
  console.error('smoke: ERROR', err?.message || err);
  if (childLog) console.error(childLog.slice(0, 800));
} finally {
  try {
    child.kill('SIGTERM');
  } catch {
    // already gone
  }
  await sleep(200);
  if (!exited) child.kill('SIGKILL');
}

console.log(failed === 0 ? '\nsmoke: PASS' : `\nsmoke: FAILED (${failed})`);
process.exit(failed === 0 ? 0 : 1);
