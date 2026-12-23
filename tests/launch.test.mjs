import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MIN_NODE_MAJOR,
  localBin,
  nodeMajor,
  npmRunInvocation,
  projectRoot,
  shouldBuild,
} from '../scripts/launch-utils.mjs';
import { packageRoot } from '../src/server/config.ts';

const temps = [];
function tempDir(prefix = 'agent-garden-launch-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  temps.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('launcher helpers', () => {
  it('parses the Node major version', () => {
    expect(MIN_NODE_MAJOR).toBe(20);
    expect(nodeMajor('20.11.1')).toBe(20);
    expect(nodeMajor('22.23.5')).toBe(22);
    expect(nodeMajor('v18.19.0')).toBe(18);
    expect(nodeMajor('')).toBeNaN();
    expect(nodeMajor('20.0.0-rc.1')).toBe(20);
  });

  it('resolves the project root from import.meta.url, including paths with spaces', () => {
    const base = tempDir();
    // Recreate the original failure mode (new URL().pathname + decodeURIComponent) with a space.
    const dir = path.join(base, 'agent garden');
    const script = path.join(dir, 'scripts', 'start.mjs');
    fs.mkdirSync(path.dirname(script), { recursive: true });
    fs.writeFileSync(script, '');
    expect(projectRoot(pathToFileURL(script).href)).toBe(path.resolve(dir));
  });

  it('packageRoot() points at the package root and survives URL-hostile characters', () => {
    const root = packageRoot();
    expect(fs.existsSync(path.join(root, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'scripts', 'start.mjs'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'assets'))).toBe(true);
  });

  it('runs npm without a shell on POSIX and through cmd.exe on Windows', () => {
    expect(npmRunInvocation('build', 'darwin')).toEqual({ command: 'npm', args: ['run', 'build'] });
    expect(npmRunInvocation('build', 'linux')).toEqual({ command: 'npm', args: ['run', 'build'] });
    expect(npmRunInvocation('build', 'win32', { ComSpec: 'C:\\Windows\\System32\\cmd.exe' })).toEqual({
      command: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/c', 'npm', 'run', 'build'],
    });
    expect(npmRunInvocation('build', 'win32', {})).toEqual({
      command: 'cmd.exe',
      args: ['/d', '/s', '/c', 'npm', 'run', 'build'],
    });
  });

  it('needs a build only when the CLI or web bundle is missing', () => {
    const root = tempDir();
    expect(shouldBuild(root)).toBe(true);
    fs.mkdirSync(path.join(root, 'dist', 'node'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'node', 'cli.js'), '');
    expect(shouldBuild(root)).toBe(true);
    fs.mkdirSync(path.join(root, 'dist', 'web'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'web', 'index.html'), '');
    expect(shouldBuild(root)).toBe(false);
  });

  it('resolves package bin scripts from their package.json (string or map form)', () => {
    const root = tempDir();
    const writePkg = (name, pkg) => {
      const dir = path.join(root, 'node_modules', name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg));
    };
    writePkg('tsx', { name: 'tsx', bin: './dist/cli.mjs' });
    writePkg('vite', { name: 'vite', bin: { vite: 'bin/vite.js' } });
    writePkg('alias', { name: 'alias', bin: { other: 'bin/other.js' } });

    expect(localBin(root, 'tsx')).toBe(path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'));
    expect(localBin(root, 'vite')).toBe(path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'));
    expect(localBin(root, 'alias')).toBe(path.join(root, 'node_modules', 'alias', 'bin', 'other.js'));
    expect(() => localBin(root, 'missing')).toThrow();
  });
});
