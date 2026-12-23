import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HARNESSES, HARNESS_IDS, harnessBadgeUrl, harnessInfo } from '../src/shared/harness';

const ASSETS = fileURLToPath(new URL('../assets/icons/', import.meta.url));

function pngSize(file: string): { w: number; h: number } {
  const buf = readFileSync(file);
  expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

describe('harness catalog', () => {
  it('resolves the six known harnesses to their own entry and badge URL', () => {
    for (const id of HARNESS_IDS) {
      const info = harnessInfo(id);
      expect(info).toBe(HARNESSES[id]);
      expect(info.id).toBe(id);
      expect(info.label.length).toBeGreaterThan(0);
      expect(info.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(harnessBadgeUrl(id)).toBe(`/assets/icons/harness/${id}.png`);
    }
    expect(HARNESS_IDS).toHaveLength(6);
    expect(Object.keys(HARNESSES).sort()).toEqual([...HARNESS_IDS].sort());
  });

  it('keeps aliases working (case, spacing, substrings)', () => {
    expect(harnessInfo('claude').id).toBe('claude-code');
    expect(harnessInfo('  Claude Code  ').id).toBe('claude-code');
    expect(harnessInfo('my-claude-agent').id).toBe('claude-code');
    expect(harnessInfo('openai').id).toBe('codex');
    expect(harnessInfo('codex-cli').id).toBe('codex');
    expect(harnessInfo('OPENCODE').id).toBe('opencode');
    expect(harnessInfo('opencode-server').id).toBe('opencode');
    expect(harnessInfo('deepseek-r1').id).toBe('deepseek');
    expect(harnessInfo('Demo').id).toBe('demo');
    expect(harnessInfo('generic').id).toBe('generic');
  });

  it('falls back to generic for any unknown or hostile runtime value without throwing', () => {
    const nullProto = Object.create(null);
    const throwing = { toString() { throw new Error('nope'); } };
    const weird: unknown[] = [
      null, undefined, '', '   ', 0, 42, NaN, Infinity, true, false, [], ['opencode'], {}, nullProto, throwing,
      Symbol('claude'), () => 'codex', '🤖🚀✨', '<script>alert(1)</script>', 'x'.repeat(10_000), 'ünknown-harness-日本語',
    ];
    for (const value of weird) {
      const info = harnessInfo(value);
      expect(info).toBe(HARNESSES.generic);
      expect(info).toEqual({ id: 'generic', label: 'Agent', color: '#b9a688' });
      expect(harnessBadgeUrl(value)).toBe('/assets/icons/harness/generic.png');
    }
  });

  it('never exposes Object.prototype keys as harness entries', () => {
    const protoKeys = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf', 'prototype', '__defineGetter__'];
    for (const key of protoKeys) {
      const info = harnessInfo(key);
      expect(info).toBe(HARNESSES.generic);
      expect(typeof info).toBe('object');
      expect(info.id).toBe('generic');
      expect(info.label).toBe('Agent');
      expect(info.color).toBe('#b9a688');
      expect(harnessBadgeUrl(key)).toBe('/assets/icons/harness/generic.png');
    }
  });

  it('has a real 160×160 PNG badge and SVG glyph for every harness id', () => {
    for (const id of HARNESS_IDS) {
      const png = `${ASSETS}harness/${id}.png`;
      const svg = `${ASSETS}harness/${id}.svg`;
      expect(pngSize(png)).toEqual({ w: 160, h: 160 });
      expect(readFileSync(svg, 'utf8')).toContain('<svg');
    }
  });
});

describe('emoji sprite sheet', () => {
  it('ships exactly one PNG sheet whose size and frames match its JSON metadata', () => {
    const dir = `${ASSETS}emoji/`;
    const pngs = readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.png'));
    expect(pngs).toEqual(['emoji-sheet.png']);

    const meta = JSON.parse(readFileSync(`${dir}emoji-sheet.json`, 'utf8')) as {
      image: string;
      cell: number;
      cols: number;
      rows: number;
      order: string[];
      frames: Record<string, { x: number; y: number; w: number; h: number }>;
    };
    expect(meta.image).toBe('emoji-sheet.png');
    const { w, h } = pngSize(`${dir}emoji-sheet.png`);
    expect({ w, h }).toEqual({ w: meta.cols * meta.cell, h: meta.rows * meta.cell });

    const frames = Object.values(meta.frames);
    expect(frames).toHaveLength(50);
    expect(meta.order).toHaveLength(50);
    for (const f of frames) {
      expect(f.w).toBe(meta.cell);
      expect(f.h).toBe(meta.cell);
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.x + f.w).toBeLessThanOrEqual(w);
      expect(f.y + f.h).toBeLessThanOrEqual(h);
    }
  });
});
