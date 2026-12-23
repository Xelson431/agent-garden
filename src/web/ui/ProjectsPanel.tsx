import { useEffect, useRef, useState } from 'react';
import type { ProjectInfo } from '../../shared/types';
import { harnessBadgeUrl, harnessInfo } from '../../shared/harness';
import { addProject, openOnboarding, refreshProjects, setProjectsOpen, setScopeRoots, switchProject, useApp } from '../lib/store';
import { CloseIcon, PlusIcon, RosterIcon } from './icons';
import { FolderPicker } from './FolderPicker';

function harnessList(p: ProjectInfo): string[] {
  return (p.harnesses ?? []).map((h) => harnessInfo(h).label);
}

function ProjectRow({ p, onSwitch }: { p: ProjectInfo; onSwitch: (p: ProjectInfo) => void }) {
  const busy = useApp((s) => s.projectBusy);
  const harnesses = harnessList(p);
  const sourceText = p.sources.includes('watched')
    ? 'being watched now'
    : harnesses.length > 0
      ? `seen via ${harnesses.join(', ')}`
      : p.sources.includes('manual')
        ? 'added by you'
        : 'found on this machine';
  return (
    <li>
      <button
        type="button"
        className="roster-row project-row"
        data-selected={p.isActive}
        disabled={busy || p.isActive}
        onClick={() => onSwitch(p)}
        title={p.root}
        aria-label={p.isActive ? `${p.name} (currently watched)` : `Switch to ${p.name}`}
      >
        <span className="project-glyph" aria-hidden="true">
          {p.isActive ? '★' : '›'}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-pixel text-[15px] leading-none text-[#ffe2a8]">{p.name}</span>
            {(p.harnesses ?? []).map((h) => {
              const info = harnessInfo(h);
              return (
                <img
                  key={h}
                  className="harness-badge-code"
                  src={harnessBadgeUrl(info.id)}
                  alt={`${info.label} sessions found here`}
                  title={`${info.label} sessions found here`}
                  width={20}
                  height={20}
                  draggable={false}
                />
              );
            })}
            {p.isActive ? <span className="project-active-pill">watching</span> : null}
          </span>
          <span className="mt-1 block truncate font-mono text-[11px] text-[#c9b89a]">{p.root}</span>
          <span className="mt-0.5 block text-[11px] text-[#a4927a]">
            {sourceText}
            {p.lastActive ? ` · active ${new Date(p.lastActive).toLocaleDateString()}` : ''}
          </span>
        </span>
      </button>
    </li>
  );
}

function ScopeSection() {
  const scopeRoots = useApp((s) => s.scopeRoots);
  const busy = useApp((s) => s.projectBusy);
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(false);

  const save = (next: string[]) => {
    void setScopeRoots(next).then((res) => {
      if (!res.ok) return;
      setInput('');
      setEditing(false);
    });
  };

  if (scopeRoots.length === 0) {
    return (
      <section
        className="rounded-[11px] border border-[#ffd27a]/40 bg-[#ffd27a]/5 px-3 py-2.5"
        aria-labelledby="scope-heading"
      >
        <h3 id="scope-heading" className="font-pixel text-[13px] leading-tight text-[#ffd27a]">
          Where do your projects live?
        </h3>
        <p className="mt-1 text-[11.5px] leading-snug text-[#c9b89a]">
          Choose folders to scan for projects. Agent Garden only lists projects inside these folders — nothing else on
          your computer is scanned.
        </p>
        <button type="button" className="btn btn-primary scope-setup-btn mt-2.5 w-full" onClick={openOnboarding}>
          Set up discovery
        </button>
      </section>
    );
  }

  return (
    <section
      className="rounded-[11px] border border-[#6b5138]/70 bg-[#1a1410]/50 px-3 py-2"
      aria-label="Project discovery folders"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 flex-1 break-words text-[11.5px] leading-snug text-[#c9b89a]">
          <span className="font-semibold text-[#e6d6b8]">Scanning only:</span> {scopeRoots.join(', ')}
        </p>
        <button
          type="button"
          className="inline-flex min-h-6 shrink-0 items-center rounded px-2 text-[11px] font-semibold text-[#ffd27a] hover:bg-[#ffd27a]/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffd873]"
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
        >
          {editing ? 'Done' : 'Edit'}
        </button>
      </div>
      {editing ? (
        <form
          className="mt-2 flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (input.trim()) save([...scopeRoots, input.trim()]);
          }}
        >
          <label htmlFor="scope-path-edit" className="sr-only">
            Add another folder to scan
          </label>
          <input
            id="scope-path-edit"
            className="project-input min-w-[150px] flex-1"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="~/another-folder"
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
          />
          <FolderPicker value={input} onPick={setInput} disabled={busy} />
          <button type="submit" className="btn btn-primary shrink-0" disabled={busy || !input.trim()}>
            Save
          </button>
          <button type="button" className="btn shrink-0" disabled={busy} onClick={() => save([])}>
            Clear
          </button>
        </form>
      ) : null}
    </section>
  );
}

export function ProjectsPanel() {
  const open = useApp((s) => s.projectsOpen);
  const projects = useApp((s) => s.projects);
  const activeId = useApp((s) => s.activeProjectId);
  const busy = useApp((s) => s.projectBusy);
  const [pathInput, setPathInput] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    void refreshProjects();
  }, [open]);

  if (!open) return null;

  const onSwitch = (p: ProjectInfo) => {
    void switchProject(p.id);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-20 bg-[#120d09]/25"
        onClick={() => setProjectsOpen(false)}
        aria-hidden="true"
      />
      <aside
        className="panel projects-panel z-40"
        role="dialog"
        aria-label="Switch project"
      >
        <header className="flex items-center justify-between gap-2 border-b border-[#6b5138]/60 px-4 py-3">
          <div>
            <h2 className="font-pixel text-[19px] leading-none text-[#ffd27a]">Projects in the garden</h2>
            <p className="mt-1 text-[11.5px] text-[#b9a688]">
              One diorama watches one folder. Agents from OpenCode, Claude Code &amp; Codex share it.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-icon shrink-0"
            onClick={() => setProjectsOpen(false)}
            aria-label="Close project switcher"
          >
            <CloseIcon size={17} />
          </button>
        </header>

        <div className="roster-scroll flex-1 overflow-y-auto px-3 py-3">
          <ScopeSection />
          <div className="mt-3">
            {projects.length === 0 ? (
              <p className="px-2 py-4 text-center text-[13px] text-[#c9b89a]">
                No projects found yet — add a folder below or start a session in OpenCode, Claude Code or Codex.
              </p>
            ) : (
              <ul className="space-y-1.5" aria-label="Known projects">
                {projects.map((p) => (
                  <ProjectRow key={p.id} p={p} onSwitch={onSwitch} />
                ))}
              </ul>
            )}
          </div>
        </div>

        <form
          className="border-t border-[#6b5138]/60 px-4 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            void addProject(pathInput).then((ok) => {
              if (ok) setPathInput('');
            });
          }}
        >
          <label htmlFor="project-path" className="roster-group-label block px-0">
            Add a folder
          </label>
          <div className="flex items-center gap-2">
            <input
              id="project-path"
              className="project-input min-w-0 flex-1"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="~/code/my-project"
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
            />
            <FolderPicker value={pathInput} onPick={setPathInput} disabled={busy} />
            <button type="submit" className="btn btn-primary shrink-0" disabled={busy || !pathInput.trim()}>
              <PlusIcon size={15} />
              <span className="hidden sm:inline">Watch</span>
            </button>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-[#a4927a]">
            Folders stay in the list for next time. The bridge only reads session files — nothing is modified and
            nothing leaves this machine.
          </p>
        </form>

        <footer className="flex items-center gap-2 border-t border-[#6b5138]/60 px-4 py-2.5 text-[11px] text-[#b9a688]">
          <RosterIcon size={14} />
          <span>
            Active: <strong className="text-[#f5ead2]">{projects.find((p) => p.id === activeId)?.name ?? '—'}</strong>
          </span>
        </footer>
      </aside>
    </>
  );
}
