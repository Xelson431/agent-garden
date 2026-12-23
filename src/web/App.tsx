import { useEffect } from 'react';
import {
  getState,
  initApp,
  selectSession,
  setGalleryOpen,
  setHelpOpen,
  setProjectsOpen,
  setRosterOpen,
  skipOnboarding,
  useApp,
} from './lib/store';
import { WorldStage } from './ui/WorldStage';
import { TopBar } from './ui/TopBar';
import { Inspector } from './ui/Inspector';
import { Chronicle } from './ui/Chronicle';
import { RosterDrawer } from './ui/RosterDrawer';
import { MapGallery } from './ui/MapGallery';
import { HelpModal } from './ui/HelpModal';
import { ProjectsPanel } from './ui/ProjectsPanel';
import { FirstRunModal } from './ui/FirstRunModal';
import { EmptyState } from './ui/EmptyState';
import { MusicPlayer } from './ui/MusicPlayer';
import { BrandMark } from './ui/icons';

export default function App() {
  const booted = useApp((s) => s.booted);
  const fatal = useApp((s) => s.fatal);
  const maps = useApp((s) => s.maps);
  const currentMapId = useApp((s) => s.currentMapId);
  const notice = useApp((s) => s.notice);

  useEffect(() => {
    void initApp();
  }, []);

  // global Escape: close the topmost layer
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const s = getState();
      if (s.onboardingOpen) skipOnboarding();
      else if (s.galleryOpen) setGalleryOpen(false);
      else if (s.helpOpen) setHelpOpen(false);
      else if (s.projectsOpen) setProjectsOpen(false);
      else if (s.rosterOpen) setRosterOpen(false);
      else if (s.selectedId) selectSession(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!booted) return <Splash />;
  if (fatal) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="panel max-w-[480px] p-6 text-center">
          <BrandMark size={44} />
          <h1 className="font-pixel mt-2 text-[24px] text-[#ffd27a]">Agent Garden could not wake up</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-[#e2d3b8]">{fatal}</p>
          <p className="mt-2 text-[12px] text-[#b9a688]">
            Make sure the bridge is running from the root of the project you want to watch.
          </p>
          <button type="button" className="btn btn-primary mt-4" onClick={() => window.location.reload()}>
            Try again
          </button>
        </div>
      </div>
    );
  }

  const map = maps.find((m) => m.id === currentMapId) ?? maps[0] ?? null;

  return (
    <div className="relative h-dvh w-screen overflow-hidden bg-[#16110d] text-[#f5ead2]">
      {map ? <WorldStage map={map} /> : null}
      <TopBar />
      <Chronicle />
      <EmptyState />
      <Inspector />
      <MusicPlayer />
      <RosterDrawer />
      <ProjectsPanel />
      <MapGallery />
      <HelpModal />
      {notice ? <NoticeToast text={notice.text} nonce={notice.nonce} /> : null}
      <FirstRunModal />
    </div>
  );
}

function NoticeToast({ text, nonce }: { text: string; nonce: number }) {
  return (
    <div
      key={nonce}
      className="panel toast pointer-events-none fixed left-1/2 top-[72px] z-50 flex -translate-x-1/2 items-center gap-2 px-3.5 py-2 text-[13px] font-semibold text-[#fff3dc] sm:top-[86px]"
      role="status"
      aria-live="polite"
    >
      <span className="inline-block h-2 w-2 rounded-full bg-[#7cc36b]" aria-hidden="true" />
      {text}
    </div>
  );
}

function Splash() {
  return (
    <div className="splash flex min-h-screen w-screen flex-col items-center justify-center gap-4 bg-[#16110d] p-6 text-center">
      <div className="splash-mark">
        <BrandMark size={72} />
      </div>
      <div>
        <h1 className="font-pixel text-[34px] leading-none tracking-wide text-[#ffd27a] sm:text-[40px]">
          Agent Garden
        </h1>
        <p className="mt-2 text-[13.5px] text-[#d9c8a6]">Waking the garden…</p>
      </div>
      <div className="splash-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
