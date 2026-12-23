import { useEffect, useRef } from 'react';
import type { SessionView } from '../../shared/types';
import { ROLE_PROFILES } from '../../shared/roles';
import { formatElapsed, shortTitle, shortStateLabel } from '../lib/format';
import { roleSpriteUrl } from '../game/sprites';
import { selectAndFocus, setDemo, setRosterOpen, useApp } from '../lib/store';
import { EventRow } from './Chronicle';
import { AgentTag, HarnessBadge, StateDot } from './bits';
import { CloseIcon, PlayIcon } from './icons';

function RosterRow({ s, selected }: { s: SessionView; selected: boolean }) {
  const portrait = roleSpriteUrl(s.role);
  const profile = ROLE_PROFILES[s.role] ?? ROLE_PROFILES.helper;
  return (
    <button
      type="button"
      className="roster-row"
      data-selected={selected}
      onClick={() => selectAndFocus(s.id)}
      aria-label={`${profile.label} ${s.agent}: ${s.title}`}
    >
      <span className="roster-avatar" aria-hidden="true">
        <img src={portrait} alt="" className="pixelated h-[46px] w-[34px] object-contain" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
          <span className="font-pixel text-[15px] leading-none text-[#ffe2a8]">{profile.label}</span>
          <AgentTag agent={s.agent} />
          <HarnessBadge harness={s.harness} />
          <span className="ml-auto text-[11px] tabular-nums text-[#a4927a]">{formatElapsed(s.elapsedMs)}</span>
        </span>
        <span className="mt-1 block text-[13px] font-medium leading-snug text-[#f5ead2]">
          {shortTitle(s.title, 64)}
        </span>
        <span className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[#c9b89a]">
          <StateDot state={s.state} />
          <span>{shortStateLabel(s.state)}</span>
          {s.currentTool ? <span className="opacity-60">· {s.currentTool}</span> : null}
          {!s.isRoot && s.parentId ? <span className="opacity-45">· subagent</span> : null}
        </span>
      </span>
    </button>
  );
}

export function RosterDrawer() {
  const open = useApp((s) => s.rosterOpen);
  const sessions = useApp((s) => s.snapshot?.sessions ?? []);
  const events = useApp((s) => s.snapshot?.events ?? []);
  const capturedAt = useApp((s) => s.snapshot?.capturedAt ?? Date.now());
  const selectedId = useApp((s) => s.selectedId);
  const mode = useApp((s) => s.snapshot?.mode ?? 'live');
  const demoBusy = useApp((s) => s.demoBusy);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRosterOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;
  const roots = sessions.filter((s) => s.isRoot);
  const children = sessions.filter((s) => !s.isRoot);
  const now = Math.max(capturedAt, Date.now() - 1000);

  return (
    <>
      <div
        className="fixed inset-0 z-20 bg-[#120d09]/35"
        onClick={() => setRosterOpen(false)}
        aria-hidden="true"
      />
      <aside
        ref={panelRef}
        className="panel fixed right-2.5 top-[70px] z-40 flex max-h-[calc(100vh-88px)] w-[min(92vw,384px)] flex-col overflow-hidden sm:right-4 sm:top-[84px] sm:max-h-[calc(100vh-100px)]"
        role="dialog"
        aria-label="Everyone in the garden"
      >
        <header className="flex items-center justify-between gap-2 border-b border-[#6b5138]/60 px-4 py-3">
          <div>
            <h2 className="font-pixel text-[19px] leading-none text-[#ffd27a]">Everyone in the garden</h2>
            <p className="mt-1 text-[11.5px] text-[#b9a688]">
              {sessions.length} {sessions.length === 1 ? 'agent' : 'agents'} on the map · click one to fly to them
            </p>
          </div>
          <button
            type="button"
            className="btn btn-icon shrink-0"
            onClick={() => setRosterOpen(false)}
            aria-label="Close crew list"
          >
            <CloseIcon size={17} />
          </button>
        </header>

        <div className="roster-scroll flex-1 overflow-y-auto px-3 py-3">
          {sessions.length === 0 ? (
            <div className="px-2 py-6 text-center">
              <p className="text-[14px] leading-relaxed text-[#e9dcc3]">
                Nobody has picked up a job in this project yet.
              </p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#b9a688]">
                Start a session in OpenCode, Claude Code or Codex inside this folder, or watch the demo troupe do a shift.
              </p>
              {mode !== 'demo' ? (
                <button type="button" className="btn btn-primary mt-4" onClick={() => void setDemo(true)} disabled={demoBusy}>
                  <PlayIcon size={15} />
                  Watch the demo
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <section aria-label="At the notice board">
                <h3 className="roster-group-label">At the notice board</h3>
                <div className="space-y-1.5">
                  {roots.length === 0 ? (
                    <p className="px-1 py-1 text-[12px] text-[#a4927a]">The keeper is away right now.</p>
                  ) : (
                    roots.map((s) => <RosterRow key={s.id} s={s} selected={s.id === selectedId} />)
                  )}
                </div>
              </section>
              <section aria-label="Out in the garden" className="mt-4">
                <h3 className="roster-group-label">Out in the garden</h3>
                <div className="space-y-1.5">
                  {children.length === 0 ? (
                    <p className="px-1 py-1 text-[12px] text-[#a4927a]">
                      No subagents right now — when the orchestrator hands out a ticket, workers appear here.
                    </p>
                  ) : (
                    children.map((s) => <RosterRow key={s.id} s={s} selected={s.id === selectedId} />)
                  )}
                </div>
              </section>
            </>
          )}

          {events.length > 0 ? (
            <section aria-label="Recent events" className="mt-5 border-t border-[#6b5138]/50 pt-3">
              <h3 className="roster-group-label">Recently</h3>
              <ul className="space-y-0.5">
                {events.slice(0, 6).map((e) => (
                  <EventRow key={e.id} e={e} now={now} onPick={(id) => selectAndFocus(id)} />
                ))}
              </ul>
            </section>
          ) : null}
        </div>

        <footer className="border-t border-[#6b5138]/60 px-4 py-2.5 text-[11px] leading-relaxed text-[#b9a688]">
          {mode === 'demo'
            ? 'Demo troupe active — scripted agents, same data pipeline as live sessions.'
            : 'Live from the coding agents on this machine — nothing leaves localhost.'}
        </footer>
      </aside>
    </>
  );
}
