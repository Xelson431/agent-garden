#!/usr/bin/env node
/**
 * Build the harness badge PNGs from local SVG glyphs.
 *
 *   assets/icons/harness/<id>.svg  ->  assets/icons/harness/<id>.png  (160x160, transparent)
 *
 * Badge colors come from src/shared/harness.ts so the PNGs stay in sync with the HARNESSES table.
 * Rendering uses Playwright's Chromium; a globally installed playwright is picked up automatically.
 *
 *   node tools/emoji/build_badges.mjs
 */
import { execSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '../..');
const HARNESS_DIR = path.join(ROOT, 'assets/icons/harness');
const HARNESS_TS = path.join(ROOT, 'src/shared/harness.ts');

const BADGE = 160;
const INK = '#2b2019';
const GLYPH_BOX = 86;

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    const globalRoot = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return import(pathToFileURL(path.join(globalRoot, 'playwright/index.mjs')).href);
  }
}

function badgeColors(source) {
  const out = {};
  for (const m of source.matchAll(/id:\s*'([a-z-]+)',\s*label:\s*'[^']*',\s*color:\s*'(#[0-9a-fA-F]{6})'/g)) {
    out[m[1]] = m[2];
  }
  return out;
}

function glyphSvg(svgText, box) {
  const viewBox = /viewBox="([^"]+)"/.exec(svgText)?.[1] ?? '0 0 24 24';
  const inner = svgText.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>[\s\S]*$/, '');
  return `<svg x="${(BADGE - box) / 2}" y="${(BADGE - box) / 2}" width="${box}" height="${box}" viewBox="${viewBox}" fill="${INK}">${inner}</svg>`;
}

function badgeHtml(color, glyph) {
  return `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}svg{display:block}</style>
<svg xmlns="http://www.w3.org/2000/svg" width="${BADGE}" height="${BADGE}" viewBox="0 0 ${BADGE} ${BADGE}">
  <rect x="8" y="8" width="144" height="144" rx="44" fill="${color}" stroke="${INK}" stroke-width="14"/>
  ${glyph}
</svg>`;
}

const colors = badgeColors(await readFile(HARNESS_TS, 'utf8'));
const ids = ['opencode', 'claude-code', 'codex', 'deepseek', 'demo', 'generic'];
const missing = ids.filter((id) => !colors[id]);
if (missing.length) throw new Error(`No color in harness.ts for: ${missing.join(', ')}`);

/** Playwright's bundled browser revision can lag the local cache; reuse any installed Chromium. */
function findChromium() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) return process.env.CHROME_BIN;
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH ||
    (process.platform === 'darwin'
      ? path.join(os.homedir(), 'Library/Caches/ms-playwright')
      : path.join(os.homedir(), '.cache/ms-playwright'));
  const hit = [];
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).sort().reverse()) {
      const base = path.join(cache, dir);
      hit.push(
        path.join(base, 'chrome-headless-shell-mac-arm64/chrome-headless-shell'),
        path.join(base, 'chrome-headless-shell-mac-x64/chrome-headless-shell'),
        path.join(base, 'chrome-headless-shell-linux64/chrome-headless-shell'),
        path.join(base, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'),
        path.join(base, 'chrome-mac/Chromium.app/Contents/MacOS/Chromium'),
        path.join(base, 'chrome-linux/chrome'),
      );
    }
  }
  for (const app of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']) hit.push(app);
  return hit.find((p) => existsSync(p));
}

const { chromium } = await loadPlaywright();
const executablePath = findChromium();
const browser = await chromium.launch(executablePath ? { executablePath } : {});
const page = await browser.newPage({ viewport: { width: BADGE, height: BADGE }, deviceScaleFactor: 1 });
for (const id of ids) {
  const glyph = glyphSvg(await readFile(path.join(HARNESS_DIR, `${id}.svg`), 'utf8'), GLYPH_BOX);
  await page.setContent(badgeHtml(colors[id], glyph));
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: BADGE, height: BADGE } });
  await writeFile(path.join(HARNESS_DIR, `${id}.png`), png);
  console.log(`badge ${id}.png  ${colors[id]}  ${png.length} bytes`);
}
await browser.close();
