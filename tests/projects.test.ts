import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isWithinRoot } from '../src/adapters/fsutil';
import type { AgentSourceAdapter, ProjectCandidate } from '../src/adapters/types';
import { packageRoot } from '../src/server/config';
import { createGardenServer } from '../src/server/http';
import { listFolders, ProjectHub, readSettings, saveScopeRoots } from '../src/server/projects';

const temps: string[] = [];
function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-garden-projects-'));
  temps.push(dir);
  return dir;
}
const real = (p: string) => fs.realpathSync.native(p);

let prevXdg: string | undefined;
beforeEach(() => {
  prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = tempDir();
});
afterEach(() => {
  if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = prevXdg;
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function stubAdapter(id: string, candidates: ProjectCandidate[]): AgentSourceAdapter {
  return {
    id,
    label: id,
    kind: 'live',
    async detect() {
      return { available: true };
    },
    async snapshot() {
      return { sourceId: id, label: id, connected: true, sessions: [], capturedAt: Date.now() };
    },
    async listProjects() {
      return candidates;
    },
  };
}

describe('isWithinRoot', () => {
  it('accepts exact and nested paths, rejects outside and sibling-prefix paths', () => {
    const root = tempDir();
    const nested = path.join(root, 'packages', 'app');
    fs.mkdirSync(nested, { recursive: true });
    const outside = tempDir();
    const sibling = `${root}-sibling`;
    fs.mkdirSync(sibling, { recursive: true });
    temps.push(sibling);

    expect(isWithinRoot(root, root)).toBe(true);
    expect(isWithinRoot(nested, root)).toBe(true);
    expect(isWithinRoot(path.join(root, 'ghost', 'dir'), root)).toBe(true);
    expect(isWithinRoot(outside, root)).toBe(false);
    expect(isWithinRoot(sibling, root)).toBe(false);
    expect(isWithinRoot(null, root)).toBe(false);
    expect(isWithinRoot(undefined, root)).toBe(false);
  });

  it('resolves symlinks in both directions', () => {
    const root = tempDir();
    const nested = path.join(root, 'inner');
    fs.mkdirSync(nested);
    const outside = tempDir();
    const holder = tempDir();
    const linkIn = path.join(holder, 'link-in');
    const linkOut = path.join(root, 'link-out');
    fs.symlinkSync(nested, linkIn);
    fs.symlinkSync(outside, linkOut);

    expect(isWithinRoot(linkIn, root)).toBe(true);
    expect(isWithinRoot(linkOut, root)).toBe(false);
  });
});

describe('settings', () => {
  it('round-trips scopeRoots through settings.json and rejects invalid folders', () => {
    const a = tempDir();
    const b = path.join(a, 'nested');
    fs.mkdirSync(b);

    expect(saveScopeRoots([a, b, a])).toEqual([real(a), real(b)]);
    const file = path.join(process.env.XDG_CONFIG_HOME!, 'agent-garden', 'settings.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ scopeRoots: [real(a), real(b)] });
    expect(readSettings()).toEqual({ scopeRoots: [real(a), real(b)] });

    expect(saveScopeRoots([])).toEqual([]);
    expect(readSettings()).toEqual({ scopeRoots: [] });

    expect(() => saveScopeRoots([path.join(a, 'missing')])).toThrow(/not found or not a directory/);
    expect(() => saveScopeRoots('not-an-array')).toThrow(/array/);
    const filePath = path.join(a, 'plain.txt');
    fs.writeFileSync(filePath, 'x');
    expect(() => saveScopeRoots([filePath])).toThrow(/not found or not a directory/);

    // Invalid persisted entries are ignored on read.
    fs.writeFileSync(file, JSON.stringify({ scopeRoots: [a, path.join(a, 'gone')] }));
    expect(readSettings()).toEqual({ scopeRoots: [real(a)] });
  });
});

describe('folder browser', () => {
  it('lists non-hidden subdirectories sorted, with parent, and rejects bad paths', () => {
    const root = tempDir();
    fs.mkdirSync(path.join(root, 'beta'));
    fs.mkdirSync(path.join(root, 'Alpha'));
    fs.mkdirSync(path.join(root, '.hidden'));
    fs.writeFileSync(path.join(root, 'notes.txt'), 'x');
    fs.symlinkSync(path.join(root, 'beta'), path.join(root, 'linkdir'));

    const listing = listFolders(root);
    expect(listing.path).toBe(real(root));
    expect(listing.parent).toBe(path.dirname(real(root)));
    expect(listing.dirs.map((d) => d.name)).toEqual(['Alpha', 'beta', 'linkdir']);
    expect(listing.dirs[0].path).toBe(path.join(real(root), 'Alpha'));
    expect(listing.parent && listFolders(listing.parent).dirs.some((d) => d.path === real(root))).toBe(true);

    expect(listFolders('/').parent).toBeNull();
    expect(() => listFolders(path.join(root, 'missing'))).toThrow(/not found or not a directory/);
    expect(() => listFolders(path.join(root, 'notes.txt'))).toThrow(/not found or not a directory/);
  });
});

describe('ProjectHub discovery scope', () => {
  it('lists adapter discoveries only inside configured scope, while keeping watched/manual projects', async () => {
    const watched = tempDir();
    const scope = tempDir();
    const nested = path.join(scope, 'repos', 'one');
    fs.mkdirSync(nested, { recursive: true });
    const outside = tempDir();

    const adapter = stubAdapter('fake', [
      { root: scope, harness: 'fake', lastActive: 5 },
      { root: nested, harness: 'fake', lastActive: 10 },
      { root: outside, harness: 'fake', lastActive: 20 },
    ]);
    const hub = new ProjectHub({ initialRoot: watched, adapters: [adapter] });

    expect(hub.getSettings()).toEqual({ scopeRoots: [] });
    const before = await hub.listProjects();
    expect(before.map((p) => p.root)).toEqual([real(watched)]);

    expect(hub.setScopeRoots([scope])).toEqual([real(scope)]);
    expect(hub.getSettings()).toEqual({ scopeRoots: [real(scope)] });

    const after = await hub.listProjects();
    const roots = after.map((p) => p.root);
    expect(roots).toContain(real(watched));
    expect(roots).toContain(real(scope));
    expect(roots).toContain(real(nested));
    expect(roots).not.toContain(real(outside));
    expect(roots[0]).toBe(real(watched));
    const nestedInfo = after.find((p) => p.root === real(nested))!;
    expect(nestedInfo.sources).toContain('fake');
    expect(nestedInfo.harnesses).toContain('fake');

    // Explicitly added folders are always allowed, even outside the discovery scope.
    await hub.addProject(outside);
    const withManual = await hub.listProjects();
    expect(withManual.find((p) => p.root === real(outside))?.sources).toContain('manual');

    // Clearing the scope hides adapter discoveries again.
    expect(hub.setScopeRoots([])).toEqual([]);
    const cleared = await hub.listProjects();
    expect(cleared.map((p) => p.root)).not.toContain(real(nested));
    expect(cleared.map((p) => p.root)).toContain(real(outside));
  });
});

describe('settings API', () => {
  it('serves GET/POST /api/settings and returns 400 for invalid folders', async () => {
    const watched = tempDir();
    const scope = tempDir();
    const hub = new ProjectHub({ initialRoot: watched, adapters: [] });
    const server = createGardenServer({
      hub,
      webDir: tempDir(),
      pkgRoot: packageRoot(),
      name: 'agent-garden',
      version: 'test',
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('server has no port');
      const base = `http://127.0.0.1:${addr.port}`;

      const get1 = await fetch(`${base}/api/settings`);
      expect(get1.status).toBe(200);
      expect(await get1.json()).toEqual({ scopeRoots: [] });

      const post = await fetch(`${base}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopeRoots: [scope] }),
      });
      expect(post.status).toBe(200);
      expect(await post.json()).toEqual({ ok: true, scopeRoots: [real(scope)] });

      const bad = await fetch(`${base}/api/settings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scopeRoots: [path.join(scope, 'nope')] }),
      });
      expect(bad.status).toBe(400);
      expect(((await bad.json()) as { error?: string }).error).toMatch(/not found or not a directory/);

      const get2 = await fetch(`${base}/api/settings`);
      expect(await get2.json()).toEqual({ scopeRoots: [real(scope)] });
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  });

  it('serves GET /api/fs/dirs for the folder browser and 400 for bad paths', async () => {
    const watched = tempDir();
    const folder = tempDir();
    fs.mkdirSync(path.join(folder, 'proj'));
    const hub = new ProjectHub({ initialRoot: watched, adapters: [] });
    const server = createGardenServer({
      hub,
      webDir: tempDir(),
      pkgRoot: packageRoot(),
      name: 'agent-garden',
      version: 'test',
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const addr = server.address();
      if (!addr || typeof addr === 'string') throw new Error('server has no port');
      const base = `http://127.0.0.1:${addr.port}`;

      const res = await fetch(`${base}/api/fs/dirs?path=${encodeURIComponent(folder)}`);
      expect(res.status).toBe(200);
      const data = (await res.json()) as { ok: boolean; path: string; parent: string | null; dirs: { name: string; path: string }[] };
      expect(data.ok).toBe(true);
      expect(data.path).toBe(real(folder));
      expect(data.dirs).toEqual([{ name: 'proj', path: path.join(real(folder), 'proj') }]);

      const bad = await fetch(`${base}/api/fs/dirs?path=${encodeURIComponent(path.join(folder, 'nope'))}`);
      expect(bad.status).toBe(400);
      expect(((await bad.json()) as { error?: string }).error).toMatch(/not found or not a directory/);
    } finally {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      });
    }
  });
});
