import type { SourceSnapshot } from '../shared/types';

export interface AdapterContext {
  /** Absolute, realpath-resolved root of the project this garden watches. */
  projectRoot: string;
  projectName: string;
  timeoutMs?: number;
}

export interface AdapterDetection {
  available: boolean;
  version?: string | null;
  note?: string | null;
}

/** A project root a harness knows about (discovered from its local state). */
export interface ProjectCandidate {
  root: string;
  harness: string;
  lastActive?: number;
}

/**
 * Universal agent-source contract.
 *
 * To teach Agent Garden about another CLI (Codex, Claude Code, ...), implement
 * this interface, expose it from `src/adapters/index.ts`, and map raw sessions
 * to `RawAgentSession` — the reducer, map and UI need no changes.
 */
export interface AgentSourceAdapter {
  id: string;
  label: string;
  kind: 'live' | 'demo';
  detect(ctx: AdapterContext): Promise<AdapterDetection>;
  snapshot(ctx: AdapterContext): Promise<SourceSnapshot>;
  /** Optional: list project roots this harness has recently worked in. */
  listProjects?(): Promise<ProjectCandidate[]>;
}
