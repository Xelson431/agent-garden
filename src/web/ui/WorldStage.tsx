import { useEffect, useRef, useState } from 'react';
import type { MapManifest, SessionView } from '../../shared/types';
import { ROLE_PROFILES } from '../../shared/roles';
import { GardenWorld } from '../game/world';
import { emitAgentCue } from '../lib/agentSounds';
import { shortTitle, stateLabel } from '../lib/format';
import {
  getWorld,
  registerWorld,
  selectSession,
  setHover,
  useApp,
} from '../lib/store';
import { HarnessBadge } from './bits';
import { MinusIcon, PlusIcon, ResetViewIcon } from './icons';

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function WorldStage({ map }: { map: MapManifest }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<GardenWorld | null>(null);
  const [ready, setReady] = useState(false);
  const [mapLoading, setMapLoading] = useState(true);
  const [fatal, setFatal] = useState<string | null>(null);

  const sessions = useApp((s) => s.snapshot?.sessions);
  const selectedId = useApp((s) => s.selectedId);
  const ambient = useApp((s) => s.settings.ambient);
  const mapId = map.id;

  // create the Pixi world once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let cancelled = false;
    const world = new GardenWorld({
      container: el,
      reducedMotion: prefersReducedMotion(),
      onSelect: (id) => selectSession(id),
      onHover: (sess) => setHover(sess ? sess.id : null),
      onCue: (cue) => emitAgentCue(cue),
      onReady: () => {
        if (!cancelled) setReady(true);
      },
    });
    worldRef.current = world;
    registerWorld(world);
    (window as unknown as { __agentGarden?: GardenWorld }).__agentGarden = world;
    world.init().catch((err) => {
      if (!cancelled) setFatal(err instanceof Error ? err.message : String(err));
    });
    return () => {
      cancelled = true;
      registerWorld(null);
      worldRef.current = null;
      world.destroy();
    };
  }, []);

  // load / swap background when the selected map changes
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    setMapLoading(true);
    void worldRef.current
      ?.setMap(map)
      .catch((err) => console.warn('map load error', err))
      .finally(() => {
        if (alive) setMapLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [ready, mapId, map]);

  // live sessions → actors
  useEffect(() => {
    if (!ready || !sessions) return;
    worldRef.current?.setSessions(sessions);
  }, [ready, sessions, mapId]);

  useEffect(() => {
    if (ready) worldRef.current?.setSelected(selectedId);
  }, [ready, selectedId]);

  useEffect(() => {
    if (ready) worldRef.current?.setAmbient(ambient);
  }, [ready, ambient]);

  // Only local raster/asset paths may reach CSS url() — never quotes, parens or external URLs.
  const bgUrl = /^\/(?:assets\/maps\/[A-Za-z0-9._-]+|mods\/[A-Za-z0-9._~%/-]+)$/.test(map.background)
    ? map.background
    : '';

  return (
    <div className="world-stage fixed inset-0 z-0 overflow-hidden">
      <div
        className="world-backdrop"
        style={bgUrl ? { backgroundImage: `url("${bgUrl}")` } : undefined}
        aria-hidden="true"
      />
      <div ref={containerRef} className="world-canvas absolute inset-0" role="application" aria-label={`${map.name} diorama`} />
      <div className="diorama-vignette pointer-events-none absolute inset-0" aria-hidden="true" />

      {(!ready || mapLoading) && !fatal ? (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="panel map-loading-pill flex items-center gap-2.5 px-4 py-2.5">
            <span className="pixel-spinner" aria-hidden="true" />
            <span className="font-pixel text-[15px] text-[#ffe2a8]">
              {!ready ? 'Waking the garden…' : `Unrolling ${map.name}…`}
            </span>
          </div>
        </div>
      ) : null}

      {fatal ? (
        <div className="absolute inset-0 z-10 flex items-center justify-center p-4">
          <div className="panel max-w-[460px] p-5 text-center">
            <h2 className="font-pixel text-[22px] text-[#ffd27a]">The canvas could not start</h2>
            <p className="mt-2 text-[13px] leading-relaxed text-[#e2d3b8]">
              WebGL may be unavailable in this browser. {fatal}
            </p>
          </div>
        </div>
      ) : null}

      {/* zoom controls */}
      <div className="zoom-cluster pointer-events-auto fixed right-2.5 top-1/2 z-20 flex -translate-y-1/2 flex-col gap-1.5 sm:right-4">
        <button type="button" className="btn btn-icon" onClick={() => getWorld()?.zoomBy(1.22)} aria-label="Zoom in" title="Zoom in">
          <PlusIcon size={18} />
        </button>
        <button type="button" className="btn btn-icon" onClick={() => getWorld()?.zoomBy(1 / 1.22)} aria-label="Zoom out" title="Zoom out">
          <MinusIcon size={18} />
        </button>
        <button type="button" className="btn btn-icon" onClick={() => getWorld()?.resetView()} aria-label="Reset camera" title="Back to the notice board">
          <ResetViewIcon size={18} />
        </button>
      </div>

      <HoverTooltip />
    </div>
  );
}

let pointerX = -999;
let pointerY = -999;

function HoverTooltip() {
  const hoverId = useApp((s) => s.hoverId);
  const selectedId = useApp((s) => s.selectedId);
  const sessions = useApp((s) => s.snapshot?.sessions);
  const session = hoverId ? sessions?.find((s) => s.id === hoverId) ?? null : null;

  // Track the pointer without triggering React renders (rAF-throttled).
  useEffect(() => {
    let raf = 0;
    const onMove = (e: PointerEvent) => {
      pointerX = e.clientX;
      pointerY = e.clientY;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const el = document.getElementById('ag-hover-tip');
        if (el) placeTooltip(el);
      });
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  useEffect(() => {
    const el = document.getElementById('ag-hover-tip');
    if (el) placeTooltip(el);
  });

  if (!session || session.id === selectedId) return null;
  const profile = ROLE_PROFILES[session.role] ?? ROLE_PROFILES.helper;
  return <TooltipCard session={session} roleLabel={profile.label} />;
}

function placeTooltip(el: HTMLElement) {
  const left = Math.max(8, Math.min(window.innerWidth - 280, pointerX + 18));
  const top = Math.max(64, Math.min(window.innerHeight - 140, pointerY - 24));
  el.style.transform = `translate3d(${left}px, ${top}px, 0)`;
}

function TooltipCard({ session, roleLabel }: { session: SessionView; roleLabel: string }) {
  return (
    <div
      id="ag-hover-tip"
      className="hover-tip pointer-events-none fixed left-0 top-0 z-20"
      style={{ width: 272, transform: 'translate3d(-999px, -999px, 0)' }}
      role="tooltip"
    >
      <div className="flex items-center gap-1.5">
        <span className="font-pixel text-[16px] leading-none text-[#ffe2a8]">{roleLabel}</span>
        <span className="agent-tag">{session.agent}</span>
        <HarnessBadge harness={session.harness} />
      </div>
      <div className="mt-1.5 line-clamp-2 text-[13px] font-semibold leading-snug text-[#fff6e6]">
        {shortTitle(session.title, 72)}
      </div>
      <div className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-[#e2d3b8]">
        <span className="state-dot" data-state={session.state} aria-hidden="true" />
        <span>{stateLabel(session.state, session.currentTool)}</span>
      </div>
      <div className="mt-1 text-[10.5px] text-[#c9b89a]">Click for the job card</div>
    </div>
  );
}
