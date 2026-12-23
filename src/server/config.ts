import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { ProjectConfig, RoleOverride } from '../shared/types';

export interface ResolvedConfig extends ProjectConfig {
  projectRoot: string;
  projectName: string;
  projectId: string;
  modsDirs: string[];
}

export function packageRoot(): string {
  // works from src/server/*.ts (dev) and dist/node/cli.js (build): two levels up
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
}

export function projectIdentity(projectRoot: string): { id: string; name: string; root: string } {
  const root = fs.realpathSync.native(projectRoot);
  let name = path.basename(root);
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { name?: string };
    if (pkg.name) name = pkg.name.replace(/^@[^/]+\//, '');
  } catch {
    // no package.json: folder name is fine
  }
  const id = crypto.createHash('sha1').update(root).digest('hex').slice(0, 10);
  return { id, name, root };
}

export function loadProjectConfig(projectRoot: string, configPath?: string): ProjectConfig {
  const candidates = configPath
    ? [path.resolve(projectRoot, configPath)]
    : [path.join(projectRoot, 'agent-garden.config.json'), path.join(projectRoot, '.agent-garden.json')];
  for (const file of candidates) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw) as ProjectConfig;
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (err) {
      if (configPath) throw new Error(`Cannot read config ${file}: ${(err as Error).message}`);
    }
  }
  return {};
}

export function roleOverridesFrom(project: ProjectConfig, modRoles: RoleOverride[]): RoleOverride[] {
  return [...(project.roles ?? []), ...modRoles].filter(
    (r): r is RoleOverride => Boolean(r && typeof r.match === 'string' && typeof r.role === 'string'),
  );
}

export function resolveConfig(projectRoot: string, cli: Partial<ProjectConfig> & { configPath?: string } = {}): ResolvedConfig {
  const absRoot = path.resolve(projectRoot);
  const identity = projectIdentity(absRoot);
  const fromFile = loadProjectConfig(identity.root, cli.configPath);
  const merged: ProjectConfig = { ...fromFile };
  for (const key of ['map', 'port', 'host', 'open', 'demo', 'ambient'] as const) {
    if (cli[key] !== undefined) (merged as Record<string, unknown>)[key] = cli[key];
  }
  if (cli.mods) merged.mods = cli.mods;
  if (cli.roles) merged.roles = cli.roles;
  const modsDirs = merged.mods?.length ? merged.mods : ['mods'];
  return {
    ...merged,
    projectRoot: identity.root,
    projectName: identity.name,
    projectId: identity.id,
    modsDirs,
  };
}
