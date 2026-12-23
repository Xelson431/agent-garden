import type { SessionState } from '../../shared/types';
import { harnessBadgeUrl, harnessInfo } from '../../shared/harness';
import { shortStateLabel } from '../lib/format';

export function StateDot({ state, pulse = true }: { state: SessionState; pulse?: boolean }) {
  const active = state === 'working' || state === 'thinking' || state === 'waiting';
  return (
    <span
      className={`state-dot ${active && pulse ? 'state-dot-live' : ''}`}
      data-state={state}
      aria-hidden="true"
    />
  );
}

export function StateBadge({ state, compact = false }: { state: SessionState; compact?: boolean }) {
  return (
    <span className="state-badge" data-state={state}>
      <StateDot state={state} />
      <span>{compact ? shortStateLabel(state) : labelFor(state)}</span>
    </span>
  );
}

export function labelFor(state: SessionState): string {
  switch (state) {
    case 'working':
      return 'Working';
    case 'thinking':
      return 'Thinking';
    case 'waiting':
      return 'Needs approval';
    case 'resting':
      return 'Napping';
    case 'done':
      return 'Done';
    case 'failed':
      return 'Snag';
    default:
      return state;
  }
}

export function AgentTag({ agent }: { agent: string }) {
  return <span className="agent-tag">{agent}</span>;
}

/** Which harness (OpenCode / Claude Code / Codex / DeepSeek / Demo…) an agent runs on. */
export function HarnessBadge({ harness, showLabel = false }: { harness: string | null | undefined; showLabel?: boolean }) {
  const info = harnessInfo(harness);
  return (
    <span className="harness-badge" title={`${info.label} agent`} data-harness={info.id}>
      <img
        className="harness-badge-code"
        src={harnessBadgeUrl(info.id)}
        alt={showLabel ? '' : info.label}
        width={20}
        height={20}
        draggable={false}
      />
      {showLabel ? <span>{info.label}</span> : null}
    </span>
  );
}
