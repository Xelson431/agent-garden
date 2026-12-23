import { useEffect, useRef } from 'react';
import { setCurrentMap, setHelpOpen, toggleAmbient, useApp } from '../lib/store';
import { CloseIcon, CopyIcon, LeafIcon, PuzzleIcon, SparkIcon } from './icons';
import { copyText } from '../lib/store';

export function HelpModal() {
  const open = useApp((s) => s.helpOpen);
  const ambient = useApp((s) => s.settings.ambient);
  const health = useApp((s) => s.health);
  const maps = useApp((s) => s.maps);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHelpOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#130e0a]/78 p-3 backdrop-blur-[3px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="How Agent Garden works"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setHelpOpen(false);
      }}
    >
      <div className="panel my-auto w-full max-w-[760px] overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-[#6b5138]/60 px-5 pb-4 pt-5 sm:px-6">
          <div>
            <h2 className="font-pixel text-[26px] leading-none text-[#ffd27a] sm:text-[30px]">
              A tiny village for your agents
            </h2>
            <p className="mt-2 max-w-[560px] text-[13.5px] leading-relaxed text-[#d9c8a6]">
              Agent Garden watches the coding agents working in <strong>this project</strong> and turns their
              day into a cozy pixel diorama. It is read-only, local, and needs no configuration.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-icon shrink-0"
            onClick={() => setHelpOpen(false)}
            aria-label="Close help"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="grid gap-5 px-5 py-5 sm:grid-cols-2 sm:px-6">
          <section>
            <h3 className="help-h">
              <SparkIcon size={16} className="text-[#f6b24a]" /> How to read the map
            </h3>
            <ul className="mt-2 space-y-2 text-[13px] leading-relaxed text-[#e6d8bf]">
              <li>
                <strong className="text-[#ffe2a8]">The keeper at the notice board</strong> is your top-level
                session. When it delegates, a ticket flies out to a worker.
              </li>
              <li>
                <strong className="text-[#ffe2a8]">Workers walk to stations</strong> that match their role — forge
                for fixers, library for explorers, easel for designers — and show their current tool in a bubble.
              </li>
              <li>
                <strong className="text-[#ffe2a8]">A red “!” bubble</strong> means a session is waiting for your
                permission. Idle agents nap on benches until their next job.
              </li>
              <li>
                Click anyone on the map, or pick them from the <strong className="text-[#ffe2a8]">Crew</strong> list,
                for the full job card.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="help-h">
              <LeafIcon size={16} className="text-[#7cc36b]" /> Quick start
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-[#e6d8bf]">
              Agent Garden is scoped to the project it is launched from. Run it from the root of the repo you
              want to watch:
            </p>
            <pre className="help-code mt-2">
              <code>cd your-project{'\n'}node /path/to/agent-garden/dist/node/cli.js</code>
            </pre>
            <p className="mt-2 text-[12.5px] leading-relaxed text-[#c9b89a]">
              Or run <code>./start.sh</code> inside the agent-garden folder to watch it directly. Then start a
              session in OpenCode, Claude Code or Codex inside the project folder. Every session, subagent and tool
              call appears on the map within a second — all three share one diorama, tagged with their harness logo.
              No plugin to install, no config to edit.
            </p>
            <button
              type="button"
              className="btn mt-3"
              onClick={() => void copyText('node /path/to/agent-garden/dist/node/cli.js', 'Copied the quick start command')}
            >
              <CopyIcon size={15} />
              Copy command
            </button>
          </section>

          <section>
            <h3 className="help-h">
              <PuzzleIcon size={16} className="text-[#7cc8dc]" /> Make it yours
            </h3>
            <ul className="mt-2 space-y-2 text-[13px] leading-relaxed text-[#e6d8bf]">
              <li>
                <strong className="text-[#ffe2a8]">Maps:</strong> {maps.length} bundled dioramas, switchable any
                time from the map button. Add your own by dropping a folder with a{' '}
                <code className="help-inline">mod.json</code> + background image into <code className="help-inline">./mods/</code>.
              </li>
              <li>
                <strong className="text-[#ffe2a8]">Role mapping:</strong> rename how agent names map to garden
                roles in <code className="help-inline">agent-garden.config.json</code> or a mod's{' '}
                <code className="help-inline">roles</code> list.
              </li>
              <li>
                <strong className="text-[#ffe2a8]">Projects:</strong> click the <strong>Project</strong> button in
                the top-left corner to choose where your projects live, switch folders, or add any path. One bridge can
                watch every project you have worked on — see <code className="help-inline">docs/ADAPTERS.md</code> for
                adding another CLI.
              </li>
            </ul>
          </section>

          <section>
            <h3 className="help-h">
              <span className="inline-block h-4 w-4 rounded-full border-2 border-current" aria-hidden="true" /> Settings &amp; shortcuts
            </h3>
            <div className="mt-2.5 flex items-center justify-between gap-3 rounded-lg border border-[#6b5138]/60 bg-black/15 px-3 py-2.5">
              <div>
                <div className="text-[13.5px] font-semibold text-[#ffe2a8]">Ambient particles</div>
                <div className="text-[12px] text-[#c9b89a]">Petals, fireflies, snow and embers</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={ambient}
                className={`switch ${ambient ? 'switch-on' : ''}`}
                onClick={toggleAmbient}
                aria-label="Toggle ambient particles"
              >
                <span className="switch-knob" />
              </button>
            </div>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px] text-[#d9c8a6]">
              <dt><kbd className="kbd">Esc</kbd></dt><dd>close panels &amp; deselect</dd>
              <dt><kbd className="kbd">Drag</kbd> / <kbd className="kbd">Pinch</kbd></dt><dd>pan the map</dd>
              <dt><kbd className="kbd">Wheel</kbd></dt><dd>zoom in and out</dd>
              <dt><kbd className="kbd">Click</kbd></dt><dd>open an agent's job card</dd>
            </dl>
            {health ? (
              <div className="mt-3 text-[11.5px] leading-relaxed text-[#a4927a]">
                Agent Garden v{health.version} · project id <code className="help-inline">{health.project.id}</code>
                {' '}· open source under MIT.
              </div>
            ) : null}
          </section>
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#6b5138]/60 px-5 py-3 text-[12px] text-[#b9a688] sm:px-6">
          <span>The garden is local-only: nothing is uploaded, no agent or session files are modified.</span>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setHelpOpen(false);
              const garden = maps.find((m) => m.id === 'garden-square');
              if (garden) setCurrentMap(garden.id);
            }}
          >
            Back to the garden
          </button>
        </footer>
      </div>
    </div>
  );
}
