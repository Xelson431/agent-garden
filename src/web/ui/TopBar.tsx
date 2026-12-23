import {
  setDemo,
  setGalleryOpen,
  setHelpOpen,
  setProjectsOpen,
  setRosterOpen,
  useApp,
} from '../lib/store';
import { setMusicOpen, useMusicOpen } from '../lib/youtube';
import {
  ChevronDown,
  HelpIcon,
  LiveIcon,
  MapIcon,
  MusicIcon,
  PlayIcon,
  RosterIcon,
  BrandMark,
} from './icons';

function FolderIcon({ size = 15, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M3.5 7.5a2 2 0 0 1 2-2h4.2l2 2.4h6.8a2 2 0 0 1 2 2v7.6a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V7.5Z" />
      <path d="M3.5 10.5h17" />
    </svg>
  );
}

export function TopBar() {
  const health = useApp((s) => s.health);
  const snapshot = useApp((s) => s.snapshot);
  const maps = useApp((s) => s.maps);
  const currentMapId = useApp((s) => s.currentMapId);
  const demoBusy = useApp((s) => s.demoBusy);
  const streamConnected = useApp((s) => s.streamConnected);
  const rosterOpen = useApp((s) => s.rosterOpen);
  const projectsOpen = useApp((s) => s.projectsOpen);
  const musicOpen = useMusicOpen();
  const projectCount = useApp((s) => s.projects.length);
  const scopeEmpty = useApp((s) => s.scopeRoots.length === 0);

  const map = maps.find((m) => m.id === currentMapId) ?? null;
  const projectName = snapshot?.project.name ?? health?.project.name ?? 'project';
  const projectRoot = snapshot?.project.root ?? health?.project.root ?? '';
  const mode = snapshot?.mode ?? 'live';
  const source = snapshot?.source;
  const stats = snapshot?.stats;

  const isDemo = mode === 'demo';
  const sourceText = isDemo
    ? 'Demo troupe'
    : source?.connected
      ? `${snapshot?.source.label ?? 'agents'}${source?.version ? ` ${source.version}` : ''} · live`
      : source?.note || 'Waiting for agents…';
  const sourceState = isDemo ? 'demo' : source?.connected ? (streamConnected ? 'live' : 'lost') : 'offline';

  return (
    <header className="topbar pointer-events-none fixed inset-x-0 top-0 z-30 flex items-start justify-between">
      {/* brand + project selector */}
      <div className="brand-panel panel pointer-events-auto flex min-w-0 items-center">
        <span className="brand-mark shrink-0" aria-hidden="true">
          <BrandMark size={30} />
        </span>
        <div className="brand-text min-w-0">
          <div className="brand-head min-w-0">
            <span className="brand-title font-pixel leading-none tracking-wide text-[#ffd27a]">Agent Garden</span>
            <span className="brand-source">
              <span className="brand-source-bullet opacity-35">•</span>
              <span className={`source-dot source-dot-${sourceState}`} aria-hidden="true" />
              <span className="brand-source-text" title={sourceText}>
                {sourceText}
              </span>
            </span>
          </div>
          <button
            type="button"
            className={`project-switch${projectsOpen ? ' is-open' : ''}${scopeEmpty ? ' is-empty' : ''}`}
            onClick={() => setProjectsOpen(!projectsOpen)}
            aria-label={
              scopeEmpty
                ? `Switch project (currently ${projectName}) — no discovery folders set`
                : `Switch project (currently ${projectName})`
            }
            aria-expanded={projectsOpen}
            title={scopeEmpty ? `${projectRoot} — set the folders where your projects live` : `${projectRoot} — click to switch project`}
          >
            <FolderIcon size={15} className="project-switch-icon" />
            <span className="project-switch-text">
              <span className="project-switch-label">Project</span>
              {scopeEmpty ? (
                <span className="project-switch-empty">Set projects folder</span>
              ) : (
                <span className="project-name">{projectName}</span>
              )}
            </span>
            {projectCount > 1 ? <span className="project-count">{projectCount}</span> : null}
            <ChevronDown size={13} className="project-switch-chevron" />
          </button>
        </div>
      </div>

      {/* live counters (desktop) */}
      <div
        className="live-counters panel pointer-events-auto hidden items-center px-1.5 py-1.5 xl:flex"
        aria-label="Live activity"
      >
        <StatChip tone="working" count={stats?.working ?? 0} label="working" />
        <span className="h-6 w-px bg-[#6b5138]/60" />
        <StatChip tone="waiting" count={stats?.waiting ?? 0} label="waiting" />
        <span className="h-6 w-px bg-[#6b5138]/60" />
        <StatChip tone="resting" count={stats?.resting ?? 0} label="resting" />
      </div>

      {/* actions */}
      <div className="top-actions pointer-events-auto flex shrink-0 items-center">
        <button
          type="button"
          className="btn map-btn"
          onClick={() => setGalleryOpen(true)}
          aria-label="Change map"
          title="Change map"
        >
          <MapIcon size={17} className="map-btn-icon" />
          {map ? (
            <img
              src={map.preview ?? map.background}
              alt=""
              className="map-btn-thumb h-6 w-9 rounded-[5px] border border-[#2b2019] object-cover"
            />
          ) : null}
          <span className="map-btn-name">{map?.name ?? 'Maps'}</span>
          <ChevronDown size={15} className="map-btn-chevron opacity-70" />
        </button>

        <button
          type="button"
          className="btn roster-btn"
          onClick={() => setRosterOpen(!rosterOpen)}
          aria-label="Everyone in the garden"
          aria-expanded={rosterOpen}
          title="Everyone in the garden"
        >
          <RosterIcon size={17} />
          <span className="roster-btn-label">Crew</span>
          <span className="roster-count">{stats?.total ?? 0}</span>
        </button>

        <button
          type="button"
          className={`btn demo-btn${isDemo ? ' btn-primary' : ''}`}
          onClick={() => void setDemo(!isDemo)}
          disabled={demoBusy}
          aria-label={isDemo ? 'Back to live mode' : 'Watch the demo troupe'}
          title={isDemo ? 'Back to live mode' : 'Watch the demo troupe (no setup needed)'}
        >
          {isDemo ? <LiveIcon size={17} /> : <PlayIcon size={15} />}
          <span className="demo-btn-label">{isDemo ? 'Back to live' : 'Demo'}</span>
        </button>

        <button
          type="button"
          className={`btn btn-icon${musicOpen ? ' btn-primary' : ''}`}
          onClick={() => {
            const next = !musicOpen;
            // Keep the right-hand panels from stacking on top of each other.
            if (next) {
              setRosterOpen(false);
              setProjectsOpen(false);
            }
            setMusicOpen(next);
          }}
          aria-label="Garden radio (music + ambient sounds)"
          aria-expanded={musicOpen}
          aria-controls={musicOpen ? 'music-panel' : undefined}
          title="Garden radio — play music and ambient sounds"
        >
          <MusicIcon size={18} />
        </button>

        <button
          type="button"
          className="btn btn-icon"
          onClick={() => setHelpOpen(true)}
          aria-label="How the garden works"
          title="How the garden works"
        >
          <HelpIcon size={19} />
        </button>
      </div>
    </header>
  );
}

function StatChip({ tone, count, label }: { tone: 'working' | 'waiting' | 'resting'; count: number; label: string }) {
  return (
    <div className="flex items-center gap-2 px-2 py-1" title={`${count} ${label}`}>
      <span className="state-dot" data-state={tone} aria-hidden="true" />
      <span className="font-pixel text-[18px] leading-none text-[#fff3dc] tabular-nums">{count}</span>
      <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#d9c8a6]">{label}</span>
    </div>
  );
}
