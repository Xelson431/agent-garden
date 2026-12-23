import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __claudeCacheTest, claudeCodeAdapter } from '../src/adapters/claude-code';
import { __codexCacheTest, codexAdapter } from '../src/adapters/codex';

const temps: string[] = [];
let tmp: string;
let prevClaude: string | undefined;
let prevCodex: string | undefined;

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-garden-adapters-'));
  temps.push(dir);
  return dir;
}

beforeEach(() => {
  __claudeCacheTest.clear();
  __codexCacheTest.clear();
  prevClaude = process.env.AGENT_GARDEN_CLAUDE_DIR;
  prevCodex = process.env.AGENT_GARDEN_CODEX_DIR;
  tmp = tempDir();
});

afterEach(() => {
  __claudeCacheTest.clear();
  __codexCacheTest.clear();
  if (prevClaude === undefined) delete process.env.AGENT_GARDEN_CLAUDE_DIR;
  else process.env.AGENT_GARDEN_CLAUDE_DIR = prevClaude;
  if (prevCodex === undefined) delete process.env.AGENT_GARDEN_CODEX_DIR;
  else process.env.AGENT_GARDEN_CODEX_DIR = prevCodex;
  for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function claudeLine(cwd: string, text = 'hello there'): string {
  return `${JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), cwd, message: { role: 'user', content: text } })}\n`;
}

function setupClaude() {
  const claude = path.join(tmp, 'claude');
  const projects = path.join(claude, 'projects');
  const proj = path.join(tmp, 'proj');
  const other = path.join(tmp, 'other');
  const slugDir = path.join(projects, '-tmp-proj');
  fs.mkdirSync(slugDir, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(other, { recursive: true });
  const realProj = fs.realpathSync(proj);
  const realOther = fs.realpathSync(other);
  const file = path.join(slugDir, 's1.jsonl');
  fs.writeFileSync(file, claudeLine(realProj));
  process.env.AGENT_GARDEN_CLAUDE_DIR = claude;
  return { claude, slugDir, file, proj: realProj, other: realOther };
}

describe('claude-code adapter cache', () => {
  it('reuses the resolved cwd until the project dir mtime changes', async () => {
    const { slugDir, file, proj, other } = setupClaude();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    const first = await claudeCodeAdapter.snapshot(ctx);
    expect(first.connected).toBe(true);
    expect(first.sessions).toHaveLength(1);
    expect(first.sessions[0].id).toBe('claude:s1');
    expect(first.sessions[0].directory).toBe(proj);
    expect(__claudeCacheTest.size()).toBe(1);

    // Rewrite the transcript head with a different cwd; dir mtime is unchanged,
    // so the cached cwd wins and no head read happens (only the session tail).
    fs.writeFileSync(file, claudeLine(other));
    const openSpy = vi.spyOn(fsp, 'open');
    const second = await claudeCodeAdapter.snapshot(ctx);
    expect(openSpy).toHaveBeenCalledTimes(1);
    openSpy.mockRestore();
    expect(second.sessions).toHaveLength(1);
    expect(second.sessions[0].directory).toBe(proj);
    expect(__claudeCacheTest.size()).toBe(1);

    // A new transcript bumps the dir mtime → cwd is re-resolved from the newest file.
    const future = new Date(Date.now() + 2000);
    const s2 = path.join(slugDir, 's2.jsonl');
    fs.writeFileSync(s2, claudeLine(other));
    fs.utimesSync(s2, future, future);
    fs.utimesSync(slugDir, future, future);
    const forProj = await claudeCodeAdapter.snapshot(ctx);
    expect(forProj.sessions).toHaveLength(0);
    const forOther = await claudeCodeAdapter.snapshot({ projectRoot: other, projectName: 'other' });
    expect(forOther.sessions).toHaveLength(2);
    expect(forOther.sessions.every((s) => s.directory === other)).toBe(true);
  });

  it('prunes removed project dirs and degrades gracefully when roots are missing', async () => {
    const { claude, slugDir, proj } = setupClaude();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    await claudeCodeAdapter.snapshot(ctx);
    expect(__claudeCacheTest.size()).toBe(1);

    fs.rmSync(slugDir, { recursive: true, force: true });
    const removed = await claudeCodeAdapter.snapshot(ctx);
    expect(removed.connected).toBe(true);
    expect(removed.sessions).toHaveLength(0);
    expect(__claudeCacheTest.size()).toBe(0);

    // Re-populate, then point at a missing ~/.claude
    fs.mkdirSync(slugDir, { recursive: true });
    fs.writeFileSync(path.join(slugDir, 's1.jsonl'), claudeLine(proj));
    await claudeCodeAdapter.snapshot(ctx);
    expect(__claudeCacheTest.size()).toBe(1);

    process.env.AGENT_GARDEN_CLAUDE_DIR = path.join(tmp, 'missing-claude');
    const missing = await claudeCodeAdapter.snapshot(ctx);
    expect(missing.connected).toBe(false);
    expect(missing.note).toContain('not found');
    expect(__claudeCacheTest.size()).toBe(0);
    expect(await claudeCodeAdapter.listProjects!()).toEqual([]);

    // Missing projects/ inside an existing ~/.claude
    fs.rmSync(path.join(claude, 'projects'), { recursive: true, force: true });
    process.env.AGENT_GARDEN_CLAUDE_DIR = claude;
    const noProjects = await claudeCodeAdapter.snapshot(ctx);
    expect(noProjects.connected).toBe(true);
    expect(noProjects.sessions).toEqual([]);
    expect(await claudeCodeAdapter.listProjects!()).toEqual([]);
  });

  it('listProjects shares the cwd cache', async () => {
    const { file, proj, other } = setupClaude();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    const snap = await claudeCodeAdapter.snapshot(ctx);
    expect(snap.sessions).toHaveLength(1);
    expect(__claudeCacheTest.size()).toBe(1);

    const listed = await claudeCodeAdapter.listProjects!();
    expect(listed.map((p) => p.root)).toEqual([proj]);
    expect(__claudeCacheTest.size()).toBe(1);

    // Head rewritten without a dir mtime change → listProjects uses the cached cwd.
    fs.writeFileSync(file, claudeLine(other));
    const listedAgain = await claudeCodeAdapter.listProjects!();
    expect(listedAgain.map((p) => p.root)).toEqual([proj]);
  });

  it('handles concurrent snapshot and listProjects calls', async () => {
    const { proj } = setupClaude();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    const [a, b, listed] = await Promise.all([
      claudeCodeAdapter.snapshot(ctx),
      claudeCodeAdapter.snapshot(ctx),
      claudeCodeAdapter.listProjects!(),
    ]);
    expect(a.sessions).toHaveLength(1);
    expect(b.sessions).toHaveLength(1);
    expect(listed.map((p) => p.root)).toEqual([proj]);
  });
});

function codexRollout(id: string, cwd: string, title = 'fix the bug'): string {
  const ts = new Date().toISOString();
  return (
    [
      JSON.stringify({ timestamp: ts, type: 'session_meta', payload: { id, cwd, model: 'gpt-5' } }),
      JSON.stringify({ timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: title }] } }),
      JSON.stringify({ timestamp: ts, type: 'event_msg', payload: { type: 'task_started' } }),
    ].join('\n') + '\n'
  );
}

function setupCodex() {
  const codex = path.join(tmp, 'codex');
  const dayDir = path.join(codex, 'sessions', '2026', '12', '23');
  const proj = path.join(tmp, 'proj');
  const other = path.join(tmp, 'other');
  fs.mkdirSync(dayDir, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(other, { recursive: true });
  const file = path.join(dayDir, 'rollout-2026-12-23T00-00-00-abc.jsonl');
  fs.writeFileSync(file, codexRollout('abc', fs.realpathSync(proj)));
  process.env.AGENT_GARDEN_CODEX_DIR = codex;
  return { codex, dayDir, file, proj: fs.realpathSync(proj), other: fs.realpathSync(other) };
}

describe('codex adapter cache', () => {
  it('reuses dir walk and head info across snapshots', async () => {
    const { file, proj } = setupCodex();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    const first = await codexAdapter.snapshot(ctx);
    expect(first.connected).toBe(true);
    expect(first.sessions).toHaveLength(1);
    expect(first.sessions[0].id).toBe('codex:abc');
    expect(first.sessions[0].title).toBe('fix the bug');
    expect(first.sessions[0].directory).toBe(proj);
    const sizes = __codexCacheTest.sizes();
    expect(sizes.dirs).toBeGreaterThan(0);
    expect(sizes.heads).toBe(1);
    expect(sizes.files).toBe(1);

    // Expire the scan TTL: dir cache + head cache still avoid opening the file head;
    // only the tail is read.
    const openSpy = vi.spyOn(fsp, 'open');
    __codexCacheTest.expire();
    const second = await codexAdapter.snapshot(ctx);
    expect(openSpy).toHaveBeenCalledTimes(1);
    expect(openSpy.mock.calls[0][0]).toBe(file);
    openSpy.mockRestore();
    expect(second.sessions).toHaveLength(1);
    expect(second.sessions[0].title).toBe('fix the bug');
  });

  it('detects new rollouts via dir mtime and prunes deleted files/head cache', async () => {
    const { dayDir, file, proj, other } = setupCodex();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    expect((await codexAdapter.snapshot(ctx)).sessions).toHaveLength(1);

    const future = new Date(Date.now() + 2000);
    const file2 = path.join(dayDir, 'rollout-2026-12-23T00-01-00-def.jsonl');
    fs.writeFileSync(file2, codexRollout('def', other));
    fs.utimesSync(file2, future, future);
    fs.utimesSync(dayDir, future, future);
    __codexCacheTest.expire();

    const second = await codexAdapter.snapshot(ctx);
    expect(second.sessions.map((s) => s.id)).toEqual(['codex:abc']);
    expect(__codexCacheTest.sizes().heads).toBe(2);

    const otherSnap = await codexAdapter.snapshot({ projectRoot: other, projectName: 'other' });
    expect(otherSnap.sessions.map((s) => s.id)).toEqual(['codex:def']);

    fs.rmSync(file);
    fs.rmSync(file2);
    fs.utimesSync(dayDir, new Date(), new Date());
    __codexCacheTest.expire();
    const third = await codexAdapter.snapshot(ctx);
    expect(third.sessions).toHaveLength(0);
    expect(__codexCacheTest.sizes().heads).toBe(0);
  });

  it('degrades gracefully when sessions/ or ~/.codex is missing', async () => {
    const { codex, proj } = setupCodex();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    expect((await codexAdapter.snapshot(ctx)).sessions).toHaveLength(1);

    fs.rmSync(path.join(codex, 'sessions'), { recursive: true, force: true });
    __codexCacheTest.expire();
    const noSessions = await codexAdapter.snapshot(ctx);
    expect(noSessions.connected).toBe(true);
    expect(noSessions.sessions).toEqual([]);
    expect(__codexCacheTest.sizes()).toEqual({ dirs: 0, heads: 0, files: 0 });

    process.env.AGENT_GARDEN_CODEX_DIR = path.join(tmp, 'missing-codex');
    const noCodex = await codexAdapter.snapshot(ctx);
    expect(noCodex.connected).toBe(false);
    expect(noCodex.note).toContain('not found');
    expect(await codexAdapter.listProjects!()).toEqual([]);
  });

  it('handles concurrent snapshot and listProjects calls', async () => {
    const { proj } = setupCodex();
    const ctx = { projectRoot: proj, projectName: 'proj' };
    const [a, b, listed] = await Promise.all([
      codexAdapter.snapshot(ctx),
      codexAdapter.snapshot(ctx),
      codexAdapter.listProjects!(),
    ]);
    expect(a.sessions).toHaveLength(1);
    expect(b.sessions).toHaveLength(1);
    expect(listed.map((p) => p.root)).toEqual([proj]);
  });
});
