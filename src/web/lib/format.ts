import type { GardenSnapshot, SessionState } from '../../shared/types';

export function formatCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function formatCost(c: number | null | undefined): string {
  if (typeof c !== 'number' || !Number.isFinite(c)) return '—';
  if (c === 0) return '$0.00';
  if (c < 0.01) return `$${c.toFixed(4)}`;
  return `$${c.toFixed(2)}`;
}

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${String(m % 60).padStart(2, '0')}m`;
}

export function formatAgo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

export function formatClock(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function stateLabel(state: SessionState, tool?: string | null): string {
  switch (state) {
    case 'working':
      return tool ? `Working · ${tool}` : 'Working';
    case 'thinking':
      return 'Thinking it over';
    case 'waiting':
      return 'Waiting for your OK';
    case 'resting':
      return 'Taking a nap';
    case 'done':
      return 'Job done — heading for a nap';
    case 'failed':
      return 'Hit a snag';
    default:
      return state;
  }
}

export function shortStateLabel(state: SessionState): string {
  switch (state) {
    case 'working':
      return 'working';
    case 'thinking':
      return 'thinking';
    case 'waiting':
      return 'needs you';
    case 'resting':
      return 'napping';
    case 'done':
      return 'done';
    case 'failed':
      return 'snag';
    default:
      return state;
  }
}

export function shortTitle(title: string, max = 44): string {
  const t = title.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function snapshotAge(snapshot: GardenSnapshot | null, now = Date.now()): string {
  if (!snapshot) return '';
  return formatAgo(now - snapshot.capturedAt);
}
