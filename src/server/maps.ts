/**
 * Map registry: builtin maps from the package's maps/ folder + mod maps from
 * <project>/mods/<name>/mod.json. Maps are pure data: a background image plus
 * normalized station anchors and ambient recipes.
 */
import fs from 'node:fs';
import path from 'node:path';
import { packageRoot } from './config';
import type { MapManifest, MapStation, RoleOverride } from '../shared/types';
import { isRoleId } from '../shared/roles';

export interface LoadedMap {
  manifest: MapManifest;
  backgroundFile: string;
  modId: string | null;
}

export interface LoadedMod {
  id: string;
  dir: string;
  name: string;
  version: string;
  description?: string;
  roles: RoleOverride[];
  maps: LoadedMap[];
}

export interface MapRegistry {
  maps: MapManifest[];
  byId: Map<string, LoadedMap>;
  mods: LoadedMod[];
  roleOverrides: RoleOverride[];
  defaultMapId: string;
}

const VALID_STATION = /^[a-z0-9][a-z0-9-_]*$/i;

export function validateMapManifest(input: unknown, sourceLabel: string): MapManifest {
  const m = input as Partial<MapManifest> | null;
  if (!m || typeof m !== 'object') throw new Error(`${sourceLabel}: map must be an object`);
  for (const key of ['id', 'name', 'tagline', 'background'] as const) {
    if (typeof m[key] !== 'string' || !(m[key] as string).trim()) {
      throw new Error(`${sourceLabel}: map.${key} is required (string)`);
    }
  }
  if (!/^[a-z0-9][a-z0-9-_]*$/i.test(m.id as string)) throw new Error(`${sourceLabel}: invalid map id "${m.id}"`);
  if (!Array.isArray(m.stations) || m.stations.length === 0) throw new Error(`${sourceLabel}: map.stations must be a non-empty array`);
  const stations: MapStation[] = (m.stations as MapStation[]).map((s, i) => {
    if (!s || typeof s.kind !== 'string' || typeof s.label !== 'string' || !Array.isArray(s.at) || s.at.length !== 2) {
      throw new Error(`${sourceLabel}: station #${i} needs { id, kind, label, at: [x, y] }`);
    }
    if (!VALID_STATION.test(s.id) || !VALID_STATION.test(s.kind)) throw new Error(`${sourceLabel}: invalid station id/kind at #${i}`);
    return {
      id: s.id,
      kind: s.kind,
      label: s.label,
      at: [Number(s.at[0]), Number(s.at[1])] as [number, number],
    };
  });
  if (!stations.some((s) => s.kind === 'kiosk')) throw new Error(`${sourceLabel}: map needs a station with kind "kiosk"`);
  const rest = Array.isArray(m.rest) ? (m.rest as [number, number][]).filter((p) => Array.isArray(p) && p.length === 2) : [];
  const ambient = Array.isArray(m.ambient) ? m.ambient : [];
  return {
    schema: 1,
    id: m.id as string,
    name: m.name as string,
    tagline: m.tagline as string,
    description: typeof m.description === 'string' ? m.description : m.tagline ?? '',
    mood: typeof m.mood === 'string' ? m.mood : 'Cozy',
    palette: {
      accent: m.palette?.accent ?? '#f6b24a',
      sky: m.palette?.sky ?? '#3a3266',
    },
    background: m.background as string,
    preview: typeof m.preview === 'string' ? m.preview : m.background,
    width: Number.isFinite(m.width) ? Number(m.width) : 1920,
    height: Number.isFinite(m.height) ? Number(m.height) : 1080,
    stations,
    rest,
    ambient,
    credits: typeof m.credits === 'string' ? m.credits : undefined,
    light:
      Array.isArray(m.light) && m.light.length === 2 && m.light.every((n) => Number.isFinite(n))
        ? ([Number(m.light[0]), Number(m.light[1])] as [number, number])
        : undefined,
    nav:
      m.nav && (Array.isArray(m.nav.walk) || Array.isArray(m.nav.block))
        ? {
            walk: (Array.isArray(m.nav.walk) ? m.nav.walk : [])
              .filter((poly) => Array.isArray(poly) && poly.length >= 3)
              .map((poly) => poly.map((pt) => [Number(pt[0]), Number(pt[1])] as [number, number])),
            block: (Array.isArray(m.nav.block) ? m.nav.block : [])
              .filter((poly) => Array.isArray(poly) && poly.length >= 3)
              .map((poly) => poly.map((pt) => [Number(pt[0]), Number(pt[1])] as [number, number])),
          }
        : undefined,
    water:
      m.water && Array.isArray(m.water.areas) && m.water.areas.length > 0
        ? {
            flow: Array.isArray(m.water.flow) && m.water.flow.length === 2 ? [Number(m.water.flow[0]) || 0, Number(m.water.flow[1]) || 0] : [0.3, 0.2],
            areas: m.water.areas
              .filter((poly) => Array.isArray(poly) && poly.length >= 3)
              .map((poly) => poly.map((pt) => [Number(pt[0]), Number(pt[1])] as [number, number])),
          }
        : undefined,
  };
}

function pngSize(file: string): { width: number; height: number } | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(24);
    const read = fs.readSync(fd, buf, 0, 24, 0);
    if (read >= 24 && buf.toString('ascii', 1, 4) === 'PNG') {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
  } catch {
    // fallthrough
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
  return null;
}

function readModRoles(input: unknown, sourceLabel: string): RoleOverride[] {
  if (!Array.isArray(input)) return [];
  const out: RoleOverride[] = [];
  for (const r of input) {
    if (r && typeof r === 'object' && typeof (r as RoleOverride).match === 'string' && typeof (r as RoleOverride).role === 'string') {
      if (!isRoleId((r as RoleOverride).role)) {
        throw new Error(`${sourceLabel}: unknown role "${(r as RoleOverride).role}" in roles`);
      }
      out.push({ match: (r as RoleOverride).match, role: (r as RoleOverride).role });
    }
  }
  return out;
}

export function loadRegistry(projectRoot: string, modDirs: string[], configuredMap?: string): MapRegistry {
  const pkg = packageRoot();
  const maps: MapManifest[] = [];
  const byId = new Map<string, LoadedMap>();
  const mods: LoadedMod[] = [];
  const roleOverrides: RoleOverride[] = [];

  const addMap = (loaded: LoadedMap) => {
    if (byId.has(loaded.manifest.id)) {
      throw new Error(`Duplicate map id "${loaded.manifest.id}" (${loaded.modId ?? 'builtin'} conflicts with an earlier map)`);
    }
    byId.set(loaded.manifest.id, loaded);
    maps.push(loaded.manifest);
  };

  // builtin maps
  const builtinDir = path.join(pkg, 'maps');
  if (fs.existsSync(builtinDir)) {
    const ids = fs
      .readdirSync(builtinDir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
    for (const id of ids) {
      const file = path.join(builtinDir, id, 'map.json');
      if (!fs.existsSync(file)) continue;
      const manifest = validateMapManifest(JSON.parse(fs.readFileSync(file, 'utf8')), file);
      const bgName = path.basename(manifest.background);
      const thumbName = `thumb/${id}.jpg`;
      const hasThumb = fs.existsSync(path.join(pkg, 'assets', 'maps', thumbName));
      addMap({
        manifest: {
          ...manifest,
          background: `/assets/maps/${bgName}`,
          preview: hasThumb ? `/assets/maps/${thumbName}` : `/assets/maps/${bgName}`,
        },
        backgroundFile: path.join(pkg, 'assets', 'maps', bgName),
        modId: null,
      });
    }
  }

  // mods from the watched project
  for (const rel of modDirs) {
    const dir = path.resolve(projectRoot, rel);
    if (!fs.existsSync(dir)) continue;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const modDir = path.join(dir, entry.name);
      const modFile = path.join(modDir, 'mod.json');
      if (!fs.existsSync(modFile)) continue;
      try {
        const raw = JSON.parse(fs.readFileSync(modFile, 'utf8')) as Record<string, unknown>;
        const id = entry.name.replace(/[^a-z0-9-_]/gi, '-').toLowerCase();
        const name = typeof raw.name === 'string' ? raw.name : entry.name;
        const mod: LoadedMod = {
          id,
          dir: modDir,
          name,
          version: typeof raw.version === 'string' ? raw.version : '0.0.0',
          description: typeof raw.description === 'string' ? raw.description : undefined,
          roles: readModRoles(raw.roles, modFile),
          maps: [],
        };
        roleOverrides.push(...mod.roles);
        const modMaps = Array.isArray(raw.maps) ? raw.maps : [];
        for (const mm of modMaps) {
          const candidate = { ...(mm as Record<string, unknown>) } as Partial<MapManifest> & Record<string, unknown>;
          const bg = typeof candidate.background === 'string' ? candidate.background : '';
          if (!bg) throw new Error(`${modFile}: each mod map needs a background file`);
          const bgSegs = bg.split(/[\\/]+/).filter(Boolean);
          if (bgSegs.length === 0 || bgSegs.some((seg) => seg === '.' || seg === '..')) {
            throw new Error(`${modFile}: background may not escape the mod folder`);
          }
          const bgFile = path.resolve(modDir, ...bgSegs);
          if (!bgFile.startsWith(modDir + path.sep)) {
            throw new Error(`${modFile}: background may not escape the mod folder`);
          }
          if (!fs.existsSync(bgFile)) throw new Error(`${modFile}: background not found: ${bg}`);
          const realModDir = fs.realpathSync.native(modDir);
          const realBg = fs.realpathSync.native(bgFile);
          if (!realBg.startsWith(realModDir + path.sep)) {
            throw new Error(`${modFile}: background may not escape the mod folder`);
          }
          const bgExt = path.extname(realBg).toLowerCase();
          if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'].includes(bgExt)) {
            throw new Error(`${modFile}: background must be a raster image (png/jpg/webp/gif/avif)`);
          }
          const size = pngSize(realBg);
          const manifest = validateMapManifest(
            {
              ...candidate,
              background: bg,
              width: candidate.width ?? size?.width ?? 1920,
              height: candidate.height ?? size?.height ?? 1080,
              mod: { id, name },
            },
            modFile,
          );
          const url = `/mods/${id}/${bgSegs.map((seg) => encodeURIComponent(seg)).join('/')}`;
          const loaded: LoadedMap = {
            manifest: { ...manifest, background: url, preview: url, mod: { id, name } },
            backgroundFile: bgFile,
            modId: id,
          };
          mod.maps.push(loaded);
          addMap(loaded);
        }
        mods.push(mod);
      } catch (err) {
        console.warn(`[agent-garden] skipped mod "${entry.name}": ${(err as Error).message}`);
      }
    }
  }

  if (maps.length === 0) throw new Error('No map presets found. Is the maps/ folder intact?');
  const listIds = maps.map((m) => m.id);
  const defaultMapId = configuredMap && byId.has(configuredMap) ? configuredMap : listIds.includes('garden-square') ? 'garden-square' : listIds[0];
  if (configuredMap && !byId.has(configuredMap)) {
    console.warn(`[agent-garden] configured map "${configuredMap}" not found; using "${defaultMapId}"`);
  }
  return { maps, byId, mods, roleOverrides, defaultMapId };
}
