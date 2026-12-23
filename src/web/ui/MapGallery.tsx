import { useEffect, useMemo, useRef } from 'react';
import { setCurrentMap, setGalleryOpen, useApp } from '../lib/store';
import { CloseIcon, MapIcon, PlusIcon } from './icons';

export function MapGallery() {
  const open = useApp((s) => s.galleryOpen);
  const maps = useApp((s) => s.maps);
  const currentId = useApp((s) => s.currentMapId);
  const mods = useApp((s) => s.mods);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGalleryOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const order = useMemo(() => {
    const list = [...maps];
    return list;
  }, [maps]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-[#130e0a]/78 p-3 backdrop-blur-[3px] sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a map"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setGalleryOpen(false);
      }}
    >
      <div className="panel gallery-panel my-auto w-full max-w-[1140px] overflow-hidden">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[#6b5138]/60 px-4 pb-4 pt-5 sm:px-6">
          <div>
            <div className="flex items-center gap-2 text-[#f6b24a]">
              <MapIcon size={18} />
              <span className="text-[11px] font-bold uppercase tracking-[0.18em]">Map presets</span>
            </div>
            <h2 className="font-pixel mt-1.5 text-[26px] leading-none text-[#ffd27a] sm:text-[32px]">
              Where shall we work today?
            </h2>
            <p className="mt-2 max-w-[620px] text-[13.5px] leading-relaxed text-[#d9c8a6]">
              The same live agents, {maps.length} handcrafted worlds. Switch whenever you like — every map gets
              its own stations, light and tiny wonders.
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="btn btn-icon shrink-0"
            onClick={() => setGalleryOpen(false)}
            aria-label="Close map gallery"
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="gallery-grid grid gap-4 p-4 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
          {order.map((m) => {
            const current = m.id === currentId;
            return (
              <button
                key={m.id}
                type="button"
                className="map-card group"
                data-current={current}
                onClick={() => setCurrentMap(m.id)}
                aria-pressed={current}
                aria-label={`${m.name} — ${m.tagline}${current ? ' (current map)' : ''}`}
              >
                <span className="map-thumb">
                  <img src={m.preview ?? m.background} alt="" className="h-full w-full object-cover" loading="lazy" />
                  <span className="map-mood">{m.mood}</span>
                  {m.mod ? <span className="map-mod">Mod · {m.mod.name}</span> : null}
                  <span className="map-stations">
                    {m.stations.filter((s) => s.kind !== 'kiosk').length} stations
                  </span>
                </span>
                <span className="map-body">
                  <span className="flex items-start justify-between gap-2">
                    <span className="font-pixel text-[21px] leading-none text-[#ffe2a8]">{m.name}</span>
                    {current ? (
                      <span className="you-are-here">You are here</span>
                    ) : (
                      <span className="map-visit">
                        Visit <span aria-hidden="true">→</span>
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block text-[13px] leading-snug text-[#e6d8bf]">{m.tagline}</span>
                  <span className="mt-2 block text-[12px] leading-relaxed text-[#b9a688]">{m.description}</span>
                </span>
              </button>
            );
          })}

          <div className="map-card map-card-add" aria-label="Make your own map">
            <span className="flex items-center gap-2 text-[#f6b24a]">
              <PlusIcon size={18} />
              <span className="font-pixel text-[18px] leading-none text-[#ffe2a8]">Build your own place</span>
            </span>
            <p className="mt-2 text-[12.5px] leading-relaxed text-[#c9b89a]">
              Maps are just data: a background picture plus station coordinates and ambient recipes. Drop a folder in{' '}
              <code className="rounded bg-black/30 px-1 py-0.5 text-[11.5px] text-[#ffe2a8]">./mods/&lt;name&gt;/</code>{' '}
              with a <code className="rounded bg-black/30 px-1 py-0.5 text-[11.5px] text-[#ffe2a8]">mod.json</code> and
              it shows up in this gallery.
            </p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-[#a4927a]">
              {mods.length > 0
                ? `${mods.length} mod${mods.length === 1 ? '' : 's'} loaded from this project.`
                : 'See docs/MODS.md in the repository for the manifest format.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
