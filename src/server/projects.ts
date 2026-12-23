import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProjectInfo, RoleOverride } from '../shared/types';
import { projectIdentity, resolveConfig, roleOverridesFrom, type ResolvedConfig } from './config';
import { loadRegistry, type MapRegistry } from './maps';
import { GardenEngine } from './engine';
import { liveAdapters } from '../adapters';
import { demoAdapter } from '../adapters/demo';
import { isWithinRoot } from '../adapters/fsutil';
import type { AgentSourceAdapter } from '../adapters/types';

export interface HubState {
  config: ResolvedConfig;
  registry: MapRegistry;
  roleOverrides: RoleOverride[];
  project: { id: string; name: string; root: string };
}

export interface ProjectHubOptions {
  initialRoot: string;
  demoForced?: boolean;
  configPath?: string;
  /** CLI --map override (applies to the initial project only). */
  initialMap?: string;
  adapters?: AgentSourceAdapter[];
}

export interface GardenSettings {
  scopeRoots: string[];
}

function configDir(): string {
  const xdg = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(xdg, 'agent-garden');
}

function manualFile(): string {
  return path.join(configDir(), 'projects.json');
}

function settingsFile(): string {
  return path.join(configDir(), 'settings.json');
}

function resolveScopeDir(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('Scope folder path is required');
  const abs = path.resolve(expandHome(raw.trim()));
  try {
    const real = fs.realpathSync.native(abs);
    if (!fs.statSync(real).isDirectory()) throw new Error('not a directory');
    return real;
  } catch {
    throw new Error(`Scope folder not found or not a directory: ${abs}`);
  }
}

/** Read persisted bridge settings; invalid/missing scope folders are ignored. */
export function readSettings(): GardenSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
  } catch {
    return { scopeRoots: [] };
  }
  const list = (parsed as { scopeRoots?: unknown } | null)?.scopeRoots;
  const scopeRoots: string[] = [];
  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item !== 'string' || !item.trim()) continue;
      try {
        const real = resolveScopeDir(item);
        if (!scopeRoots.includes(real)) scopeRoots.push(real);
      } catch {
        // ignore invalid entries
      }
    }
  }
  return { scopeRoots };
}

export interface FolderListing {
  path: string;
  parent: string | null;
  dirs: { name: string; path: string }[];
}

/** List immediate (non-hidden) subdirectories of a folder for the in-app folder browser. */
export function listFolders(input: unknown): FolderListing {
  const raw = typeof input === 'string' && input.trim() ? input.trim() : '~';
  const abs = path.resolve(expandHome(raw));
  let real: string;
  try {
    real = fs.realpathSync.native(abs);
    if (!fs.statSync(real).isDirectory()) throw new Error('not a directory');
  } catch {
    throw new Error(`Folder not found or not a directory: ${abs}`);
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(real, { withFileTypes: true });
  } catch {
    throw new Error(`Could not read folder: ${real}`);
  }
  const dirs: { name: string; path: string }[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(real, entry.name);
    let isDir = entry.isDirectory();
    if (!isDir && entry.isSymbolicLink()) {
      try {
        isDir = fs.statSync(full).isDirectory();
      } catch {
        isDir = false;
      }
    }
    if (isDir) dirs.push({ name: entry.name, path: full });
  }
  dirs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const up = path.dirname(real);
  return { path: real, parent: up === real ? null : up, dirs: dirs.slice(0, 400) };
}

/** Validate and persist discovery scope folders; throws a descriptive Error on invalid input. */
export function saveScopeRoots(input: unknown): string[] {
  if (!Array.isArray(input)) throw new Error('scopeRoots must be an array of folder paths');
  const scopeRoots: string[] = [];
  for (const item of input) {
    const real = resolveScopeDir(item);
    if (!scopeRoots.includes(real)) scopeRoots.push(real);
  }
  const file = settingsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ scopeRoots }, null, 2) + '\n');
  return scopeRoots;
}

function readManualRoots(): string[] {
  try {
    const parsed = JSON.parse(fs.readFileSync(manualFile(), 'utf8')) as unknown;
    const list = Array.isArray(parsed) ? parsed : (parsed as { projects?: unknown })?.projects;
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeManualRoots(roots: string[]): void {
  const file = manualFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ projects: roots }, null, 2) + '\n');
}

function expandHome(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/**
 * Owns "which project is the garden watching right now": loads that project's
 * config, map/mod registry and role overrides, swaps the engine context, and
 * advertises a list of switchable projects discovered from every adapter + manual list.
 */
export class ProjectHub {
  state: HubState;
  readonly engine: GardenEngine;
  private adapters: AgentSourceAdapter[];
  private configPath?: string;
  private switching = false;

  constructor(opts: ProjectHubOptions) {
    this.adapters = opts.adapters ?? liveAdapters;
    this.configPath = opts.configPath;
    this.state = this.loadProject(opts.initialRoot, opts.initialMap);
    this.engine = new GardenEngine({
      project: this.state.project,
      roleOverrides: this.state.roleOverrides,
      demoForced: opts.demoForced,
      liveAdapters: this.adapters,
      demoAdapter,
    });
  }

  private loadProject(root: string, mapOverride?: string): HubState {
    fs.accessSync(root, fs.constants.R_OK);
    const cli: { configPath?: string; map?: string } = {};
    if (this.configPath) cli.configPath = this.configPath;
    if (mapOverride) cli.map = mapOverride;
    const config = resolveConfig(root, cli);
    const registry = loadRegistry(config.projectRoot, config.modsDirs, config.map);
    const roleOverrides = roleOverridesFrom(config, registry.roleOverrides);
    return {
      config,
      registry,
      roleOverrides,
      project: { id: config.projectId, name: config.projectName, root: config.projectRoot },
    };
  }

  private safeIdentity(root: string): { id: string; name: string; root: string } | null {
    try {
      if (!fs.statSync(root).isDirectory()) return null;
      return projectIdentity(root);
    } catch {
      return null;
    }
  }

  /** Current settings slice for GET /api/settings. */
  getSettings(): GardenSettings {
    return readSettings();
  }

  /** Validate + persist discovery scope folders for POST /api/settings. */
  setScopeRoots(input: unknown): string[] {
    return saveScopeRoots(input);
  }

  /** List subdirectories for GET /api/fs/dirs (folder browser). */
  listFolders(input: unknown): FolderListing {
    return listFolders(input);
  }

  /** Every project the bridge knows about: watched root, config entries, manual list, in-scope adapter discoveries. */
  async listProjects(): Promise<ProjectInfo[]> {
    type Acc = { root: string; sources: Set<string>; harnesses: Set<string>; lastActive: number };
    const acc = new Map<string, Acc>();
    const add = (rawRoot: string, source: string, harness?: string, lastActive?: number) => {
      const idn = this.safeIdentity(rawRoot);
      if (!idn) return;
      let entry = acc.get(idn.root);
      if (!entry) {
        entry = { root: idn.root, sources: new Set(), harnesses: new Set(), lastActive: 0 };
        acc.set(idn.root, entry);
      }
      entry.sources.add(source);
      if (harness) entry.harnesses.add(harness);
      if (lastActive && lastActive > entry.lastActive) entry.lastActive = lastActive;
    };

    add(this.state.project.root, 'watched');
    for (const r of readManualRoots()) add(expandHome(r), 'manual');
    for (const r of this.state.config.projects ?? []) add(path.resolve(this.state.project.root, expandHome(r)), 'config');
    const { scopeRoots } = readSettings();
    if (scopeRoots.length > 0) {
      await Promise.all(
        this.adapters.map(async (a) => {
          if (!a.listProjects) return;
          try {
            const found = await a.listProjects();
            for (const c of found) {
              if (!scopeRoots.some((root) => isWithinRoot(c.root, root))) continue;
              add(c.root, a.id, c.harness ?? a.id, c.lastActive);
            }
          } catch {
            // discovery is best-effort
          }
        }),
      );
    }

    const activeId = this.state.project.id;
    const list: ProjectInfo[] = [];
    for (const entry of acc.values()) {
      const idn = this.safeIdentity(entry.root);
      if (!idn) continue;
      list.push({
        id: idn.id,
        name: idn.name,
        root: idn.root,
        sources: [...entry.sources],
        harnesses: [...entry.harnesses],
        lastActive: entry.lastActive || undefined,
        isActive: idn.id === activeId,
      });
    }
    list.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      if (a.root === this.state.config.projectRoot) return -1;
      return (b.lastActive ?? 0) - (a.lastActive ?? 0) || a.name.localeCompare(b.name);
    });
    return list;
  }

  /** Remember a project root in the user's manual list so it stays in the switcher. */
  async addProject(rawPath: string): Promise<ProjectInfo> {
    const expanded = expandHome(String(rawPath ?? '').trim());
    if (!expanded) throw new Error('Project path is required');
    const abs = path.resolve(this.state.project.root, expanded);
    let real: string;
    try {
      real = fs.realpathSync.native(abs);
      if (!fs.statSync(real).isDirectory()) throw new Error('not a directory');
    } catch {
      throw new Error(`Folder not found: ${abs}`);
    }
    const roots = new Set(readManualRoots().map((r) => { try { return fs.realpathSync.native(expandHome(r)); } catch { return r; } }));
    if (!roots.has(real)) {
      roots.add(real);
      writeManualRoots([...roots]);
    }
    const list = await this.listProjects();
    const found = list.find((p) => p.root === real);
    if (found) return found;
    const idn = projectIdentity(real);
    return { id: idn.id, name: idn.name, root: idn.root, sources: ['manual'], harnesses: [], isActive: idn.id === this.state.project.id };
  }

  /** Switch the garden to another project (by id or root path). */
  async switchProject(idOrRoot: string): Promise<ProjectInfo> {
    const key = String(idOrRoot ?? '').trim();
    if (!key) throw new Error('Project id is required');
    if (this.switching) throw new Error('Already switching projects');
    this.switching = true;
    try {
      const projects = await this.listProjects();
      const target = projects.find(
        (p) => p.id === key || p.root === key || (process.platform === 'win32' && p.root.toLowerCase() === key.toLowerCase()),
      );
      if (!target) throw new Error(`Unknown project: ${key}`);
      if (target.isActive) return target;
      const next = this.loadProject(target.root);
      this.state = next;
      this.engine.setProject(next.project, next.roleOverrides);
      const updated = await this.listProjects();
      return updated.find((p) => p.id === next.project.id) ?? target;
    } finally {
      this.switching = false;
    }
  }
}
