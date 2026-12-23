/**
 * Animated sprite sheets (AI-generated per-role frames, finalized into
 * high-res pixel art by tools/kie/finalize_sheets.py).
 *
 * Each role sheet PNG is a grid: rows = animations (walk_down, walk_up,
 * walk_right, idle, work, nap, cheer), columns = frames. Textures are sliced
 * into shared sub-textures once at load; actors swap frame textures while
 * playing (no per-frame CPU skinning).
 */
import { Assets, Rectangle, Texture } from 'pixi.js';
import type { RoleId } from '../../shared/types';

export interface SheetRowInfo {
  row: number;
  frames: number;
  fps: number;
  loop: boolean;
}

export interface RoleSheetManifest {
  role: RoleId;
  frameW: number;
  frameH: number;
  baselineY: number;
  centerX: number;
  characterHeight: number;
  rows: Record<string, SheetRowInfo>;
}

export interface RoleSheet {
  manifest: RoleSheetManifest;
  rows: Record<string, Texture[]>;
}

const sheetCache = new Map<RoleId, RoleSheet>();
let loading: Promise<void> | null = null;

/** Load all available role sheets listed in /assets/sprites/sheets/index.json. */
export function loadRoleSheets(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const res = await fetch('/assets/sprites/sheets/index.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const parsed = (await res.json()) as { roles?: Record<string, RoleSheetManifest> };
      const manifests: Record<string, RoleSheetManifest> = parsed?.roles ?? {};
      await Promise.all(
        Object.entries(manifests).map(async ([role, manifest]) => {
          try {
            if (!manifest || !manifest.rows) return;
            const tex = await Assets.load<Texture>(`/assets/sprites/sheets/${role}.png`);
            tex.source.scaleMode = 'nearest';
            tex.source.autoGenerateMipmaps = false;
            const rows: Record<string, Texture[]> = {};
            for (const [name, info] of Object.entries(manifest.rows)) {
              const frames: Texture[] = [];
              for (let i = 0; i < info.frames; i++) {
                frames.push(
                  new Texture({
                    source: tex.source,
                    frame: new Rectangle(i * manifest.frameW, info.row * manifest.frameH, manifest.frameW, manifest.frameH),
                  }),
                );
              }
              rows[name] = frames;
            }
            sheetCache.set(role as RoleId, { manifest, rows });
          } catch (err) {
            console.warn('[agent-garden] could not load sprite sheet for', role, err);
          }
        }),
      );
    } catch {
      // Sheets are optional; actors fall back to the rig.
    }
  })();
  return loading;
}

export function roleSheet(role: RoleId): RoleSheet | null {
  return sheetCache.get(role) ?? null;
}

export function hasAnySheets(): boolean {
  return sheetCache.size > 0;
}
