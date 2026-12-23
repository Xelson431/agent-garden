#!/usr/bin/env node
// Cross-platform launcher: ensures Node 20+, builds on first run, then starts the bridge.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { MIN_NODE_MAJOR, nodeMajor, npmRunInvocation, projectRoot, shouldBuild } from './launch-utils.mjs';

const root = projectRoot(import.meta.url);

if (!(nodeMajor() >= MIN_NODE_MAJOR)) {
  console.error(`Agent Garden needs Node.js ${MIN_NODE_MAJOR}+ (found ${process.version}).`);
  console.error(`Install Node.js ${MIN_NODE_MAJOR}+ from https://nodejs.org and run this again.`);
  process.exit(1);
}

if (shouldBuild(root)) {
  console.log('First run: building Agent Garden (this takes a moment)...');
  const npm = npmRunInvocation('build');
  const build = spawnSync(npm.command, npm.args, { cwd: root, stdio: 'inherit' });
  if (build.error) {
    console.error(`agent-garden: could not run npm: ${build.error.message}`);
    process.exit(1);
  }
  if (build.status !== 0) process.exit(build.status ?? 1);
}

const cli = path.join(root, 'dist', 'node', 'cli.js');
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
let stopping = false;
let stoppedBySignal = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    stoppedBySignal = true;
    if (child.exitCode !== null || child.signalCode !== null) return;
    // A second Ctrl+C force-kills; on Windows kill() always terminates, so map it to a clean exit below.
    child.kill(stopping ? 'SIGKILL' : signal);
    stopping = true;
  });
}
child.on('error', (err) => {
  console.error(`agent-garden: failed to start: ${err.message}`);
  process.exit(1);
});
child.on('exit', (code, signal) => {
  if (stoppedBySignal) process.exit(0);
  if (signal) process.exit(1);
  process.exit(code ?? 1);
});
