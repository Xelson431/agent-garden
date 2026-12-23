/**
 * Runtime art assets: AI-generated role sprites (Seedream 5.5), the single
 * pixel-art emoji sheet (tools/emoji/build_emoji_sheet.py), harness badge PNGs
 * (tools/emoji/build_badges.mjs), plus small canvas-built helpers (bubbles,
 * shadows). Everything is loaded once and shared across every actor — 50
 * agents cost the same GPU memory as 10. Asset loading is best-effort per
 * file so one missing image never blocks the garden.
 */
import { Assets, Rectangle, Texture } from 'pixi.js';
import type { RoleId } from '../../shared/types';
import { ROLE_IDS, ROLE_PROFILES } from '../../shared/roles';
import { HARNESS_IDS, harnessBadgeUrl, harnessInfo } from '../../shared/harness';

/** Height of a character sprite in world pixels (on the 1920x1080 map). */
export const SPRITE_WORLD_H = 112;
/** World size of a speech bubble (high-res canvas drawn at 4× then mipmapped). */
export const BUBBLE_WORLD_W = 84;
export const BUBBLE_WORLD_H = 76;
/**
 * Source pixel sizes of an emoji sheet cell / harness badge texture (for scaling sprites).
 * 96 = the 24-logical-px cell ×4 written by tools/emoji/build_emoji_sheet.py.
 */
export const EMOJI_TEX_SIZE = 96;
export const BADGE_TEX_SIZE = 160;

interface EmojiSheetMeta {
  image?: unknown;
  frames?: Record<string, { x: number; y: number; w: number; h: number }>;
}

export const EMOJI = {
  wrench: '1f527',
  hammer: '1f528',
  laptop: '1f4bb',
  gear: '2699',
  memo: '1f4dd',
  book: '1f4d6',
  feather: '1fab6',
  palette: '1f3a8',
  magnifier: '1f50e',
  globe: '1f310',
  envelope: '2709',
  sparkles: '2728',
  check: '2705',
  question: '2753',
  hourglass: '23f3',
  alert: '2757',
  sleep: '1f4a4',
  boom: '1f4a5',
  thinking: '1f914',
  party: '1f389',
  incoming: '1f4e8',
  barrier: '1f6a7',
  satellite: '1f4e1',
  search: '1f50d',
  testtube: '1f9ea',
  cards: '1f5c2',
  pen: '1f58a',
  herb: '1f33f',
  droplet: '1f4a7',
  coffee: '2615',
  bug: '1f41b',
  compass: '1f9ed',
  shield: '1f6e1',
  lantern: '1f3ee',
  telescope: '1f52d',
  scroll: '1f4dc',
  clipboard: '1f4cb',
  robot: '1f916',
  speech: '1f4ac',
  eyes: '1f440',
  sleepy: '1f634',
  rocket: '1f680',
  fire: '1f525',
  star: '2b50',
  brush: '1f58c',
  map: '1f5fa',
  briefcase: '1f4bc',
  dart: '1f3af',
  tools: '1f6e0',
  theatre: '1f3ad',
} as const;

export type BubbleTone = 'paper' | 'sky' | 'rose' | 'lilac' | 'leaf' | 'slate';

const TONE_FILL: Record<BubbleTone, { top: string; bottom: string }> = {
  paper: { top: '#fffdf6', bottom: '#f9e9cc' },
  sky: { top: '#f0f9ff', bottom: '#cfe9ff' },
  rose: { top: '#fff1ef', bottom: '#ffd2d2' },
  lilac: { top: '#f7f3ff', bottom: '#e2d9ff' },
  leaf: { top: '#f3fce9', bottom: '#d7efc3' },
  slate: { top: '#eef3f9', bottom: '#d2ddea' },
};

let assetsPromise: Promise<void> | null = null;
const roleTextures = new Map<RoleId, Texture>();
const emojiTextures = new Map<string, Texture>();
const bubbleTextures = new Map<BubbleTone, Texture>();
const harnessTextures = new Map<string, Texture>();
const sparkTextures = new Map<string, Texture>();
let shadowTex: Texture | null = null;

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, nearest = false): Texture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  draw(ctx);
  const tex = Texture.from(canvas);
  tex.source.scaleMode = nearest ? 'nearest' : 'linear';
  if (!nearest) tex.source.autoGenerateMipmaps = true;
  tex.source.resolution = 1;
  return tex;
}

function buildHelpers(): void {
  // --- speech bubbles (one high-res canvas per tone, 4× world size) ---
  // Single closed path = rounded body + integrated tail, so the ink outline
  // runs unbroken around the whole bubble; gradient fill, no seam patches.
  const S = 4;
  const W = BUBBLE_WORLD_W * S; // 336
  const H = BUBBLE_WORLD_H * S; // 304
  const x0 = 8;
  const x1 = W - 8;
  const y0 = 8;
  const y1 = 216;
  const r = 64;
  const tailL = 132;
  const tailR = 204;
  const tipX = 168;
  const tipY = H - 12;
  for (const tone of Object.keys(TONE_FILL) as BubbleTone[]) {
    const colors = TONE_FILL[tone];
    bubbleTextures.set(
      tone,
      canvasTexture(W, H, (ctx) => {
        ctx.beginPath();
        ctx.moveTo(x0 + r, y0);
        ctx.lineTo(x1 - r, y0);
        ctx.arcTo(x1, y0, x1, y0 + r, r);
        ctx.lineTo(x1, y1 - r);
        ctx.arcTo(x1, y1, x1 - r, y1, r);
        ctx.lineTo(tailR, y1);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(tailL, y1);
        ctx.lineTo(x0 + r, y1);
        ctx.arcTo(x0, y1, x0, y1 - r, r);
        ctx.lineTo(x0, y0 + r);
        ctx.arcTo(x0, y0, x0 + r, y0, r);
        ctx.closePath();
        const grad = ctx.createLinearGradient(0, y0, 0, tipY);
        grad.addColorStop(0, colors.top);
        grad.addColorStop(1, colors.bottom);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.lineWidth = 16;
        ctx.strokeStyle = '#2b2019';
        ctx.stroke();
      }),
    );
  }

  // --- soft shadow (radial ellipse) ---
  shadowTex = canvasTexture(128, 64, (ctx) => {
    ctx.save();
    ctx.translate(64, 32);
    ctx.scale(1, 0.5);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 62);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.72)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-64, -64, 128, 128);
    ctx.restore();
  });
}

/** Load all shared textures once. Safe to call multiple times; a missing file is logged and skipped. */
export function loadGameAssets(): Promise<void> {
  if (assetsPromise) return assetsPromise;
  assetsPromise = (async () => {
    const warn = (what: string, err: unknown) => console.warn(`[agent-garden] could not load ${what}`, err);
    const jobs: Promise<void>[] = [];

    for (const role of ROLE_IDS) {
      jobs.push(
        Assets.load<Texture>(roleSpriteUrl(role))
          .then((tex) => {
            tex.source.scaleMode = 'linear';
            tex.source.autoGenerateMipmaps = true;
            roleTextures.set(role, tex);
          })
          .catch((err) => warn(`sprite ${role}`, err)),
      );
    }

    // One pixel-art sheet for every bubble/FX emoji, sliced into shared sub-textures.
    jobs.push(
      (async () => {
        const res = await fetch('/assets/icons/emoji/emoji-sheet.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const meta = (await res.json()) as EmojiSheetMeta;
        const image = typeof meta.image === 'string' ? meta.image.split('/').pop() || 'emoji-sheet.png' : 'emoji-sheet.png';
        const sheet = await Assets.load<Texture>(`/assets/icons/emoji/${image}`);
        sheet.source.scaleMode = 'nearest';
        sheet.source.autoGenerateMipmaps = true;
        for (const [code, f] of Object.entries(meta.frames ?? {})) {
          if (!f || ![f.x, f.y, f.w, f.h].every(Number.isFinite)) continue;
          emojiTextures.set(
            code,
            new Texture({ source: sheet.source, frame: new Rectangle(f.x, f.y, f.w, f.h) }),
          );
        }
      })().catch((err) => warn('emoji sheet', err)),
    );

    for (const id of HARNESS_IDS) {
      jobs.push(
        Assets.load<Texture>(harnessBadgeUrl(id))
          .then((tex) => {
            tex.source.scaleMode = 'linear';
            tex.source.autoGenerateMipmaps = true;
            harnessTextures.set(id, tex);
          })
          .catch((err) => warn(`harness badge ${id}`, err)),
      );
    }

    await Promise.allSettled(jobs);
    buildHelpers();
  })();
  return assetsPromise;
}

export function roleSpriteUrl(role: RoleId): string {
  return `/assets/sprites/${role}.png`;
}

export function roleTexture(role: RoleId): Texture | null {
  return roleTextures.get(role) ?? roleTextures.get('helper') ?? null;
}

/** Aspect ratio (width / height) of a role's trimmed sprite. */
export function roleAspect(role: RoleId): number {
  const tex = roleTexture(role);
  if (!tex) return 0.62;
  return tex.width / Math.max(1, tex.height);
}

export function emojiTexture(code: string): Texture | null {
  return emojiTextures.get(code) ?? emojiTextures.get(EMOJI.gear) ?? null;
}

export function bubbleTexture(tone: BubbleTone): Texture | null {
  return bubbleTextures.get(tone) ?? null;
}

export function harnessTexture(harness: string): Texture | null {
  const id = harnessInfo(harness).id;
  return harnessTextures.get(id) ?? harnessTextures.get('generic') ?? null;
}

export function shadowTexture(): Texture | null {
  return shadowTex;
}

export function sparkTexture(color: string): Texture {
  const hit = sparkTextures.get(color);
  if (hit) return hit;
  const tex = canvasTexture(32, 32, (ctx) => {
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
  });
  sparkTextures.set(color, tex);
  return tex;
}

/** Best emoji code for a tool name (works across OpenCode / Claude Code / Codex name styles). */
export function emojiForTool(tool: string | null | undefined): string {
  const t = (tool ?? '').toLowerCase();
  if (!t) return EMOJI.gear;
  if (/shell|bash|exec|pty|terminal|command|run|codex/.test(t)) return EMOJI.laptop;
  if (/read|view|cat\b/.test(t)) return EMOJI.book;
  if (/edit|multiedit|patch|replace|apply_patch|write|create/.test(t)) return EMOJI.pen;
  if (/grep|glob|find|list|search_files|\bls\b|locate/.test(t)) return EMOJI.search;
  if (/web|fetch|http|browse|search|url/.test(t)) return EMOJI.globe;
  if (/task|agent|subagent|delegate|spawn/.test(t)) return EMOJI.incoming;
  if (/skill/.test(t)) return EMOJI.sparkles;
  if (/todo|plan|update_plan/.test(t)) return EMOJI.check;
  if (/test/.test(t)) return EMOJI.testtube;
  if (/question|ask/.test(t)) return EMOJI.question;
  if (/notebook|notebookedit/.test(t)) return EMOJI.memo;
  return EMOJI.gear;
}

export function roleSignature(role: RoleId): string {
  return ROLE_PROFILES[role]?.signature ?? EMOJI.gear;
}

// ---------------------------------------------------------------------------
//  Liveness helpers: flowing water ripples, cloud shadows, birds
// ---------------------------------------------------------------------------

let waterTex: Texture | null = null;
let birdTex: Texture | null = null;
let cloudTex: Texture | null = null;

/** Seamlessly tileable caustic ripple highlights (white on transparent). */
export function waterRippleTexture(): Texture {
  if (waterTex) return waterTex;
  const S = 512;
  const tex = canvasTexture(S, S, (ctx) => {
    ctx.lineCap = 'round';
    let seed = 20261223;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 52; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const len = 46 + rnd() * 82;
      const curve = (rnd() - 0.5) * 26;
      const width = 2.4 + rnd() * 3.2;
      const alpha = 0.3 + rnd() * 0.34;
      ctx.lineWidth = width;
      ctx.strokeStyle = `rgba(228, 248, 255, ${alpha.toFixed(3)})`;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx < -130 || cx > S + 130 || cy < -60 || cy > S + 60) continue;
          ctx.beginPath();
          ctx.moveTo(cx - len / 2, cy);
          ctx.quadraticCurveTo(cx, cy + curve, cx + len / 2, cy);
          ctx.stroke();
        }
      }
    }
    for (let i = 0; i < 30; i++) {
      const x = rnd() * S;
      const y = rnd() * S;
      const r = 1.8 + rnd() * 2.6;
      const alpha = 0.3 + rnd() * 0.3;
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha.toFixed(3)})`;
      for (const ox of [-S, 0, S]) {
        for (const oy of [-S, 0, S]) {
          const cx = x + ox;
          const cy = y + oy;
          if (cx < -8 || cx > S + 8 || cy < -8 || cy > S + 8) continue;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  });
  tex.source.addressMode = 'repeat';
  waterTex = tex;
  return tex;
}

/** White silhouette of a small flying bird (tinted at spawn). */
export function birdTexture(): Texture {
  if (birdTex) return birdTex;
  birdTex = canvasTexture(22, 14, (ctx) => {
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(2, 8.5);
    ctx.quadraticCurveTo(6.5, 2, 11, 8);
    ctx.quadraticCurveTo(15.5, 2, 20, 8.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.fillStyle = '#ffffff';
    ctx.ellipse(11, 9, 1.8, 1.2, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  return birdTex;
}

/** Soft round blob used for drifting cloud shadows (white, tinted at spawn). */
export function cloudTexture(): Texture {
  if (cloudTex) return cloudTex;
  cloudTex = canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  return cloudTex;
}
