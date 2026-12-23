import type { MapManifest, MapStation, RoleId, RoleOverride } from './types';

export interface RoleProfile {
  id: RoleId;
  label: string;
  blurb: string;
  /** Station kinds this role prefers, best first. */
  stations: string[];
  /** Orchestrators/managers belong at the notice board even before they delegate. */
  staysAtKiosk?: boolean;
  /** Default pixel-emoji sheet code used as the role's signature when no tool is known. */
  signature: string;
}

/**
 * Ten archetypes. Agents are matched to one of these by semantic keywords in
 * their name (stock or custom, any harness) — so "researcher", "Explore",
 * "codex explorer" and "codebase analyst" all become Scouts.
 */
export const ROLE_PROFILES: Record<RoleId, RoleProfile> = {
  keeper: {
    id: 'keeper',
    label: 'Keeper',
    blurb: 'Runs the notice board, hands out tickets and keeps the square moving.',
    stations: ['kiosk', 'court'],
    staysAtKiosk: true,
    signature: '2709',
  },
  artisan: {
    id: 'artisan',
    label: 'Artisan',
    blurb: 'Builds, fixes and ships at the forge-workbench.',
    stations: ['workshop', 'garden'],
    signature: '1f528',
  },
  scout: {
    id: 'scout',
    label: 'Scout',
    blurb: 'Reads the land, searches far and wide, brings back answers.',
    stations: ['library', 'observatory', 'watch'],
    signature: '1f50d',
  },
  painter: {
    id: 'painter',
    label: 'Painter',
    blurb: 'Sketches interfaces and paints new ideas at the easel.',
    stations: ['atelier', 'press'],
    signature: '1f58c',
  },
  inspector: {
    id: 'inspector',
    label: 'Inspector',
    blurb: 'Checks every detail against the plan and signs off.',
    stations: ['court', 'observatory', 'library', 'kiosk'],
    signature: '1f4cb',
  },
  warden: {
    id: 'warden',
    label: 'Warden',
    blurb: 'Keeps watch, reviews for trouble and guards the gates.',
    stations: ['watch', 'court'],
    signature: '1f6e1',
  },
  gardener: {
    id: 'gardener',
    label: 'Gardener',
    blurb: 'Tidies up, prunes dead code and keeps the beds healthy.',
    stations: ['garden', 'workshop'],
    signature: '1f33f',
  },
  scribe: {
    id: 'scribe',
    label: 'Scribe',
    blurb: 'Writes it down, keeps the changelog honest and the docs clear.',
    stations: ['press', 'library', 'atelier'],
    signature: '1fab6',
  },
  starfarer: {
    id: 'starfarer',
    label: 'Starfarer',
    blurb: 'Studies the big picture from the observatory dome.',
    stations: ['observatory', 'library', 'watch'],
    signature: '2728',
  },
  helper: {
    id: 'helper',
    label: 'Helper',
    blurb: 'A willing pair of hands for whatever comes up.',
    stations: ['workshop', 'garden', 'press', 'kiosk'],
    signature: '1f527',
  },
};

export const ROLE_IDS = Object.keys(ROLE_PROFILES) as RoleId[];

/**
 * Keyword → role table. Researched against stock agent names from OpenCode
 * (build, plan, general…), Claude Code (claude, general-purpose, Explore,
 * Plan, claude-code-guide, statusline-setup, output-style-setup, web-fetch),
 * Codex (default, worker, explorer) and the common oh-my-opencode-slim /
 * community names (orchestrator, fixer, oracle, janitor…).
 */
const ROLE_RULES: Array<[RegExp, RoleId]> = [
  [
    /orchestrat|orchestra|chief|tech.?lead|team.?lead|\blead\b|manager|foreman|dispatcher|coordinator|conductor|supervisor|director|maestro|inventory|warehouse|stock|supply|logistics|procure|sales|support|customer|reception|shopkeeper|cashier|community/i,
    'keeper',
  ],
  [
    /fixer|fix(e[sd])?\b|\bdev\b|developer|coder|engineer|builder|implement|frontend|backend|fullstack|full-stack|programmer|^build$|^codex$|^claude$|^main$|^default$|^worker$|general-purpose|^code\b|software/i,
    'artisan',
  ],
  [
    /explor|explore|researcher|research|scout|search|investigat|librar|analy[sz]|find|claude-code-guide|web-fetch|\bplan(ner|ning)?\b|architect|strateg|\bdata\b|intel|metrics|benchmark/i,
    'scout',
  ],
  [/design|ui|ux|visual|paint|artist|illustrat|brand|frontend-design|social|media|content|marketing|\bseo\b|growth|influencer|instagram|tiktok|youtube|creative/i, 'painter'],
  [/validat|verif|proctor|test|\bqa\b|quality|inspect|review|arbiter|judge|critic|audit|checker/i, 'inspector'],
  [/paladin|hunter|security|guard|sentinel|watch|sheriff|skeptic|defender|red.?team|compliance|safety|secops|pentest/i, 'warden'],
  [/janitor|clean|garden|groundsk|maintenance|tidy|housekeep|devops|hygiene/i, 'gardener'],
  [/document|scribe|writer|docs|chronicl|note|readme|copywriter|output-style|statusline|typist|editor|copy|blog|newsletter|translat|localiz/i, 'scribe'],
  [/observ|oracle|starfar|astronom|vision|dream|explain|reasoner|thinker|council|councillor/i, 'starfarer'],
];

/** Resolve an arbitrary agent name into one of the garden archetypes. */
export function resolveRole(agent: string | null | undefined, overrides: RoleOverride[] = []): RoleId {
  const name = String(agent ?? '').trim();
  for (const o of overrides) {
    if (!o || !o.match) continue;
    const m = o.match;
    const hit = m.endsWith('*')
      ? name.toLowerCase().startsWith(m.slice(0, -1).toLowerCase())
      : name.toLowerCase() === m.toLowerCase();
    if (hit && isRoleId(o.role)) return o.role;
  }
  if (!name) return 'helper';
  for (const [re, role] of ROLE_RULES) {
    if (re.test(name)) return role;
  }
  return 'helper';
}

export function isRoleId(v: string): v is RoleId {
  return Object.prototype.hasOwnProperty.call(ROLE_PROFILES, v);
}

export interface StationContext {
  isRoot: boolean;
  role: RoleId;
  /** Number of child sessions this session has spawned. */
  children?: number;
  /** Explicit override (set by the reducer): root acting as the director. */
  delegator?: boolean;
}

/**
 * Adaptive routing:
 *  - A root session that has delegated (children > 0) OR has a manager role
 *    stays at the kiosk as the keeper / ticket dispatcher.
 *  - A solo root coder (e.g. stock `build`, Claude Code `claude`, Codex
 *    `codex`) with no children walks to their role's station like everyone
 *    else — the notice board stays an unstaffed job board.
 *  - Children always go to their role's favourite station, or the kiosk.
 */
export function pickStation(
  map: Pick<MapManifest, 'stations'>,
  session: StationContext,
  usage?: Record<string, number>,
): MapStation | null {
  const stations = map.stations ?? [];
  if (stations.length === 0) return null;
  const kiosk = stations.find((s) => s.kind === 'kiosk') ?? stations[0];
  const profile = ROLE_PROFILES[session.role] ?? ROLE_PROFILES.helper;
  const delegator = session.delegator ?? ((session.children ?? 0) > 0 || Boolean(profile.staysAtKiosk));
  if (session.isRoot && delegator) return kiosk;
  for (const kind of profile.stations) {
    const matches = stations.filter((s) => s.kind === kind);
    if (matches.length === 0) continue;
    if (matches.length === 1 || !usage) return matches[0];
    // Several buildings of the same kind: spread agents across the least busy one.
    let best = matches[0];
    let bestUse = usage[best.id] ?? 0;
    for (let i = 1; i < matches.length; i++) {
      const u = usage[matches[i].id] ?? 0;
      if (u < bestUse) {
        best = matches[i];
        bestUse = u;
      }
    }
    return best;
  }
  return kiosk;
}

/**
 * Deterministic slot offset (world px) so several agents can share a station.
 * Slot 0 is exactly the station anchor; extra agents fan out around it.
 */
const SLOT_PATTERN: Array<[number, number]> = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, 1],
  [-2, 0],
  [2, 0],
  [0, 2],
];

export function stationSlot(index: number, worldWidth: number): { dx: number; dy: number } {
  const [cx, cy] = SLOT_PATTERN[Math.min(Math.max(index, 0), SLOT_PATTERN.length - 1)];
  const stepX = Math.max(28, worldWidth * 0.024);
  const stepY = Math.max(14, worldWidth * 0.011);
  return { dx: cx * stepX, dy: cy * stepY };
}
