import type { AgentSourceAdapter } from './types';
import { openCodeAdapter } from './opencode';
import { claudeCodeAdapter } from './claude-code';
import { codexAdapter } from './codex';
import { demoAdapter } from './demo';

export type { AgentSourceAdapter, AdapterContext, AdapterDetection, ProjectCandidate } from './types';
export { openCodeAdapter, claudeCodeAdapter, codexAdapter, demoAdapter };

/**
 * Registered live adapters, in priority order. Their sessions are merged on
 * the same map, each tagged with a `harness` id. Add new CLIs here.
 */
export const liveAdapters: AgentSourceAdapter[] = [openCodeAdapter, claudeCodeAdapter, codexAdapter];
export const demoSource: AgentSourceAdapter = demoAdapter;

export function adapterById(id: string): AgentSourceAdapter | undefined {
  return [...liveAdapters, demoAdapter].find((a) => a.id === id);
}
