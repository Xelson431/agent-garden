import { useEffect, useState } from 'react';
import { describeEvent } from '../../shared/reduce';
import type { GardenEvent, SessionState } from '../../shared/types';
import { formatAgo } from '../lib/format';
import { selectAndFocus, useApp } from '../lib/store';
import { ChevronDown, SparkIcon } from './icons';

function eventTone(e: GardenEvent): SessionState | 'note' {
  switch (e.kind) {
    case 'waiting':
      return 'waiting';
    case 'failed':
      return 'failed';
    case 'completed':
      return 'done';
    case 'spawned':
      return 'working';
    case 'started':
      return 'thinking';
    default:
      return 'resting';
  }
}

function eventGlyph(e: GardenEvent): string {
  switch (e.kind) {
    case 'spawned':
      return '✉';
    case 'started':
      return '▸';
    case 'completed':
      return '✓';
    case 'failed':
      return '!';
    case 'waiting':
      return '!';
    case 'resting':
      return 'z';
    default:
      return '•';
  }
}

export function EventRow({
  e,
  now,
  onPick,
}: {
  e: GardenEvent;
  now: number;
  onPick?: (sessionId: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="event-row group flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ffd873]"
        onClick={() => onPick?.(e.sessionId)}
      >
        <span className="event-glyph mt-0.5" data-kind={e.kind} aria-hidden="true">
          {eventGlyph(e)}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] leading-snug text-[#f2e6cf]">{describeEvent(e)}</span>
          <span className="mt-0.5 block text-[11px] text-[#b9a688]">{formatAgo(Math.max(0, now - e.at))}</span>
        </span>
      </button>
    </li>
  );
}

export function Chronicle() {
  const events = useApp((s) => s.snapshot?.events ?? []);
  const sessionIds = useApp((s) => s.snapshot?.sessions.map((x) => x.id).join('|') ?? '');
  const capturedAt = useApp((s) => s.snapshot?.capturedAt ?? Date.now());
  const [open, setOpen] = useState(true);

  // keep "12s ago" honest between snapshots
  const [, force] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => force((n) => n + 1), 5000);
    return () => window.clearInterval(t);
  }, []);
  const now = Math.max(capturedAt, Date.now() - 1000);
  const ids = new Set(sessionIds ? sessionIds.split('|') : []);

  return (
    <section className="chronicle pointer-events-auto fixed bottom-4 left-4 z-20 hidden w-[330px] md:block" aria-label="Chronicle">
      <div className="panel overflow-hidden">
        <header className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2">
            <SparkIcon size={16} className="text-[#f6b24a]" />
            <h2 className="font-pixel text-[16px] leading-none text-[#ffd27a]">Chronicle</h2>
            <span className="text-[11px] text-[#b9a688]">what just happened</span>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-[#d9c8a6] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#ffd873]"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-label={open ? 'Collapse chronicle' : 'Expand chronicle'}
          >
            <ChevronDown size={16} className={`transition-transform ${open ? '' : 'rotate-180'}`} />
          </button>
        </header>
        {open ? (
          <div className="border-t border-[#6b5138]/50 px-1.5 pb-2 pt-1">
            {events.length === 0 ? (
              <p className="px-2 py-3 text-[12.5px] leading-relaxed text-[#c9b89a]">
                Nothing has happened yet. Start a session in OpenCode and the first ticket will be pinned to the board.
              </p>
            ) : (
              <ul className="chronicle-list max-h-[210px] space-y-0.5 overflow-y-auto pr-0.5">
                {events.slice(0, 12).map((e) => (
                  <EventRow
                    key={e.id}
                    e={e}
                    now={now}
                    onPick={(id) => {
                      if (ids.has(id)) selectAndFocus(id);
                    }}
                  />
                ))}
              </ul>
            )}
            <div className="px-2 pt-1 text-[10.5px] uppercase tracking-[0.12em] text-[#8f7d63]">
              newest first · click a line to fly there
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
