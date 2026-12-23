import { ROLE_PROFILES } from '../../shared/roles';
import { formatCompact, formatCost, formatElapsed, shortTitle, stateLabel } from '../lib/format';
import { focusSelected, selectAndFocus, selectSession, useApp, useSelectedSession } from '../lib/store';
import { roleSpriteUrl } from '../game/sprites';
import { AgentTag, HarnessBadge, StateBadge } from './bits';
import { CloseIcon, FocusIcon } from './icons';

export function Inspector() {
  const session = useSelectedSession();
  const snapshot = useApp((s) => s.snapshot);
  if (!session) return null;

  const profile = ROLE_PROFILES[session.role] ?? ROLE_PROFILES.helper;
  const portrait = roleSpriteUrl(session.role);
  const parent = session.parentId ? snapshot?.sessions.find((x) => x.id === session.parentId) : null;
  const isDemo = snapshot?.mode === 'demo';
  const title = stateLabel(session.state, session.currentTool);

  const cells: Array<{ k: string; v: string; wide?: boolean; mono?: boolean }> = [
    { k: 'Model', v: session.model ?? '—', wide: true, mono: true },
    { k: 'On the job', v: formatElapsed(session.elapsedMs) },
    { k: 'Tokens', v: formatCompact(session.tokens) },
    { k: 'Cost', v: formatCost(session.cost) },
  ];
  if (session.isRoot && session.children > 0) {
    cells.push({ k: 'Jobs handed out', v: `${session.activeChildren} active · ${session.children} total` });
  }

  return (
    <aside
      className="panel-paper inspector-card pointer-events-auto p-4 pt-5"
      aria-label={`Details for ${session.title}`}
    >
      <div className="tape" aria-hidden="true" />
      <div className="flex items-start gap-3">
        <div className="portrait-frame shrink-0" aria-hidden="true">
          <img src={portrait} alt="" draggable={false} className="pixelated h-[74px] w-[54px] object-contain" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="font-pixel text-[20px] leading-none text-[#2b2019]">{profile.label}</h2>
            <AgentTag agent={session.agent} />
            <HarnessBadge harness={session.harness} showLabel />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StateBadge state={session.state} />
            {session.waiting && <span className="text-[12px] font-semibold text-[#a63a2e]">your turn!</span>}
          </div>
        </div>
        <button
          type="button"
          className="paper-close"
          onClick={() => selectSession(null)}
          aria-label="Close details"
        >
          <CloseIcon size={17} />
        </button>
      </div>

      <h3 className="inspector-title mt-3 text-[17px] font-semibold leading-snug text-[#2b2019]">
        “{session.title}”
      </h3>
      {parent ? (
        <div className="inspector-parent mt-1 text-[12.5px] text-[#6a5540]">
          Reporting to{' '}
          <button
            type="button"
            className="font-semibold text-[#7a4420] underline decoration-dotted underline-offset-2 hover:text-[#2b2019]"
            onClick={() => selectAndFocus(parent.id)}
          >
            {shortTitle(parent.title, 40)}
          </button>
        </div>
      ) : (
        <div className="inspector-parent mt-1 text-[12.5px] text-[#6a5540]">{profile.blurb}</div>
      )}

      <div className="inspector-status mt-3 rounded-lg border border-[#2b2019]/20 bg-[#e7d7b8]/70 px-3 py-2.5">
        <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#2b2019]">
          <span className="tool-bullet" data-state={session.state} aria-hidden="true" />
          <span>{title}</span>
        </div>
        {session.toolHint ? (
          <code className="tool-hint mt-1.5 block truncate rounded bg-[#2b2019]/10 px-2 py-1 text-[12px] text-[#4a3626]">
            {session.toolHint}
          </code>
        ) : null}
      </div>

      <dl className="inspector-meta mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
        {cells.map((c) => (
          <div key={c.k} className={c.wide ? 'col-span-2' : ''}>
            <dt className="text-[10.5px] font-bold uppercase tracking-[0.13em] text-[#8a6a4a]">{c.k}</dt>
            <dd className={`truncate text-[13px] font-semibold text-[#2b2019] ${c.mono ? 'font-mono text-[12px]' : ''}`} title={c.v}>
              {c.v}
            </dd>
          </div>
        ))}
      </dl>

      <button type="button" className="btn btn-primary inspector-focus mt-4 w-full" onClick={focusSelected}>
        <FocusIcon size={16} />
        Focus on map
      </button>
      {isDemo ? (
        <p className="mt-2 text-[11.5px] leading-snug text-[#6a5540]">
          Demo troupe agent — switch <strong>Back to live</strong> to watch real sessions.
        </p>
      ) : null}
    </aside>
  );
}
