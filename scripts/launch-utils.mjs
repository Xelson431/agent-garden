// Shared helpers for the Node launchers (scripts/start.mjs, scripts/dev.mjs). Plain ESM so they work before any build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MIN_NODE_MAJOR = 20;

export function nodeMajor(version = process.versions.node) {
  return Number.parseInt(String(version).replace(/^v/, '').split('.')[0], 10);
}

/** Package root from a script's import.meta.url (scripts/*.mjs lives one level below it). */
export function projectRoot(metaUrl) {
  return path.resolve(path.dirname(fileURLToPath(metaUrl)), '..');
}

/** npm invocation without `shell: true`: npm is npm.cmd on Windows, which Node only launches via cmd.exe. */
export function npmRunInvocation(script, platform = process.platform, env = process.env) {
  if (platform !== 'win32') return { command: 'npm', args: ['run', script] };
  return { command: env.ComSpec || env.COMSPEC || 'cmd.exe', args: ['/d', '/s', '/c', 'npm', 'run', script] };
}

/** True when the built bridge CLI or web bundle is missing. */
export function shouldBuild(root) {
  return (
    !fs.existsSync(path.join(root, 'dist', 'node', 'cli.js')) ||
    !fs.existsSync(path.join(root, 'dist', 'web', 'index.html'))
  );
}

/**
 * Absolute path to a package's bin script inside node_modules, runnable as `node <file>` on every
 * platform (no .cmd shims, no shell, so killing the child kills the real process).
 */
export function localBin(root, name) {
  const dir = path.join(root, 'node_modules', name);
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const rel = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin?.[name] ?? Object.values(pkg.bin ?? {})[0]);
  if (typeof rel !== 'string' || !rel) throw new Error(`No bin entry found for ${name}`);
  return path.join(dir, rel);
}
