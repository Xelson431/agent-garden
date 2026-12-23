/** Universal types shared by adapters, the bridge and the web client. */

export type SessionState = 'working' | 'thinking' | 'waiting' | 'resting' | 'done' | 'failed';

export type RoleId =
  | 'keeper'
  | 'artisan'
  | 'scout'
  | 'painter'
  | 'inspector'
  | 'warden'
  | 'gardener'
  | 'scribe'
  | 'starfarer'
  | 'helper';

export type KnownStationKind =
  | 'kiosk'
  | 'workshop'
  | 'library'
  | 'atelier'
  | 'court'
  | 'watch'
  | 'garden'
  | 'press'
  | 'observatory';

/** A normalized session emitted by any adapter (OpenCode, demo, future CLIs). */
export interface RawAgentSession {
  id: string;
  parentId: string | null;
  title: string;
  agent: string;
  active: boolean;
  waiting?: boolean;
  currentTool?: string | null;
  toolStatus?: 'running' | 'streaming' | 'completed' | 'error' | null;
  toolHint?: string | null;
  model?: string | null;
  tokens?: number;
  cost?: number | null;
  createdAt: number;
  updatedAt: number;
  outcome?: 'succeeded' | 'failed' | 'interrupted' | null;
  directory?: string | null;
  /** Which harness produced this session: 'opencode', 'claude-code', 'codex', 'demo', … */
  harness?: string;
}

export interface SourceSnapshot {
  sourceId: string;
  label: string;
  connected: boolean;
  version?: string | null;
  note?: string | null;
  sessions: RawAgentSession[];
  capturedAt: number;
}

export interface SessionView {
  id: string;
  parentId: string | null;
  title: string;
  agent: string;
  role: RoleId;
  roleLabel: string;
  state: SessionState;
  active: boolean;
  waiting: boolean;
  isRoot: boolean;
  currentTool: string | null;
  toolStatus: 'running' | 'streaming' | 'completed' | 'error' | null;
  toolHint: string | null;
  model: string | null;
  tokens: number;
  cost: number | null;
  createdAt: number;
  updatedAt: number;
  elapsedMs: number;
  children: number;
  activeChildren: number;
  directory?: string | null;
  /** Harness id + display label (for the harness badge). */
  harness: string;
  harnessLabel: string;
  /** True when this root session is acting as the director at the notice board. */
  delegator: boolean;
}

export type GardenEventKind =
  | 'spawned'
  | 'started'
  | 'completed'
  | 'failed'
  | 'waiting'
  | 'resting'
  | 'notice';

export interface GardenEvent {
  id: string;
  at: number;
  kind: GardenEventKind;
  sessionId: string;
  agent: string;
  role: RoleId;
  title: string;
}

export interface GardenStats {
  working: number;
  waiting: number;
  resting: number;
  total: number;
  children: number;
  roots: number;
}

export interface GardenSnapshot {
  project: { id: string; name: string; root: string };
  mode: 'live' | 'demo';
  source: {
    id: string;
    label: string;
    connected: boolean;
    version?: string | null;
    note?: string | null;
  };
  capturedAt: number;
  startedAt: number;
  sessions: SessionView[];
  events: GardenEvent[];
  stats: GardenStats;
}

export interface RoleOverride {
  match: string;
  role: string;
}

/** Ambient particle recipes a map can ask the renderer to run. */
export type AmbientKind = 'petals' | 'leaves' | 'snow' | 'fireflies' | 'embers' | 'sparkles' | 'clouds' | 'birds';

export interface MapAmbient {
  type: AmbientKind;
  count: number;
  color?: string;
  speed?: number;
}

export interface MapStation {
  id: string;
  /** Semantic kind used for role matching ('kiosk', 'workshop', 'library', ...). */
  kind: string;
  label: string;
  /** Normalized [0..1] coordinates on the background image. */
  at: [number, number];
}

/** Normalized polygon: array of [x, y] points in 0..1 image coordinates. */
export type NormPoly = [number, number][];

/**
 * Navigation data for a map. "walk" polygons describe open ground agents may
 * occupy (plazas, paths, bridge decks); walkable is the union of them.
 */
export interface NavSpec {
  walk: NormPoly[];
  /** Solid obstacle polygons carved out of the walkable area (roofs, fountains, trees...). */
  block?: NormPoly[];
}

/** Animated water overlay: polygons (normalized) + dominant flow direction. */
export interface WaterSpec {
  flow: [number, number];
  areas: NormPoly[];
}

export interface MapManifest {
  schema: 1;
  id: string;
  name: string;
  tagline: string;
  description: string;
  mood: string;
  palette: { accent: string; sky: string };
  background: string;
  preview?: string;
  width: number;
  height: number;
  stations: MapStation[];
  rest: [number, number][];
  ambient: MapAmbient[];
  credits?: string;
  mod?: { id: string; name: string } | null;
  /** Normalized position of the main light source (sun/moon) for cast shadows. */
  light?: [number, number];
  /** Walkable ground polygons used for path finding (agents never enter water/walls). */
  nav?: NavSpec;
  water?: WaterSpec;
}

/** A project the bridge knows how to watch. */
export interface ProjectInfo {
  id: string;
  name: string;
  root: string;
  /** Where the bridge learned about this project. */
  sources: string[];
  /** Harness ids seen for this project (e.g. ['opencode', 'claude-code']). */
  harnesses: string[];
  /** Recent activity timestamp if known. */
  lastActive?: number;
  isActive: boolean;
}

export interface ProjectConfig {
  map?: string;
  port?: number;
  host?: string;
  open?: boolean;
  demo?: boolean;
  mods?: string[];
  roles?: RoleOverride[];
  ambient?: boolean;
  /** Extra project roots (absolute or relative to this project) to list in the project switcher. */
  projects?: string[];
}

export interface HealthInfo {
  ok: true;
  name: string;
  version: string;
  project: { id: string; name: string; root: string };
  defaultMap: string;
  source: { id: string; label: string; connected: boolean; version?: string | null; note?: string | null };
  maps: string[];
}
