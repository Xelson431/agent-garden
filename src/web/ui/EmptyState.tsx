import { setDemo, setHelpOpen, useApp } from '../lib/store';
import { PlayIcon } from './icons';

export function EmptyState() {
  const snapshot = useApp((s) => s.snapshot);
  const demoBusy = useApp((s) => s.demoBusy);
  const helpOpen = useApp((s) => s.helpOpen);
  const galleryOpen = useApp((s) => s.galleryOpen);
  const rosterOpen = useApp((s) => s.rosterOpen);
  const selectedId = useApp((s) => s.selectedId);
  const booted = useApp((s) => s.booted);

  if (!booted || !snapshot) return null;
  if (snapshot.mode === 'demo') return null;
  if (snapshot.sessions.length > 0) return null;
  if (helpOpen || galleryOpen || rosterOpen || selectedId) return null;

  const connected = snapshot.source.connected;
  const project = snapshot.project.name;
  const note = snapshot.source.note;

  return (
    <section
      className="panel empty-card pointer-events-auto fixed bottom-4 left-1/2 z-20 w-[min(94vw,560px)] -translate-x-1/2 p-5 text-center sm:bottom-6 sm:p-6 md:left-[calc(50%+60px)]"
      aria-label="No agents yet"
    >
      <div className="mx-auto mb-2 flex h-11 w-11 items-center justify-center rounded-xl border-2 border-[#6b5138] bg-[#1d1611]">
        <span className="font-pixel text-[24px] leading-none text-[#f6b24a]">z</span>
      </div>
      <h2 className="font-pixel text-[23px] leading-tight text-[#ffd27a]">
        {connected ? `No one is working in ${project} yet` : 'The garden is quiet'}
      </h2>
      <p className="mx-auto mt-2 max-w-[440px] text-[13.5px] leading-relaxed text-[#e2d3b8]">
        {connected ? (
          <>
            Start a session in <strong>OpenCode</strong>, <strong>Claude Code</strong> or <strong>Codex</strong> inside this
            folder. When a job starts — or is handed to a subagent — the keeper appears at the notice board and the
            crew heads out to their stations.
          </>
        ) : (
          <>
            Agent Garden is watching <strong>{project}</strong> but no agent source answered. Run{' '}
            <code className="empty-inline">opencode</code>, Claude Code or Codex in this folder and the garden
            wakes up by itself — or take the demo troupe for a spin right now.
          </>
        )}
      </p>
      {!connected && note ? (
        <p className="mx-auto mt-2 max-w-[440px] text-[11.5px] leading-snug text-[#a4927a]">{note}</p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        <button type="button" className="btn btn-primary" onClick={() => void setDemo(true)} disabled={demoBusy}>
          <PlayIcon size={15} />
          {demoBusy ? 'Clocking in…' : 'Watch the demo troupe'}
        </button>
        <button type="button" className="btn" onClick={() => setHelpOpen(true)}>
          How does this work?
        </button>
      </div>
      <p className="mt-3 text-[11.5px] text-[#a4927a]">
        Live in this project only · nothing leaves your machine
      </p>
    </section>
  );
}
