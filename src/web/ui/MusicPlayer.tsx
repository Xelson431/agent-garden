import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type SVGProps } from 'react';
import { getState, useApp } from '../lib/store';
import {
  DEFAULT_VOLUME,
  YT_STATE,
  embedFor,
  loadYouTubeApi,
  parseMusicInput,
  playerConfigFor,
  playerErrorText,
  providerLabel,
  readStoredMusic,
  setMusicOpen,
  sourceDisplayLabel,
  useMusicOpen,
  writeStoredMusic,
  youtubeOEmbedUrl,
  type MusicSource,
  type YtPlayer,
} from '../lib/youtube';
import {
  AMBIENT_IDS,
  AMBIENT_PRESETS,
  AMBIENT_SOUNDS,
  AmbientEngine,
  activePresetId,
  applyAmbientPreset,
  clampVolume,
  defaultAmbientConfig,
  hasEnabledAmbient,
  isAmbientAudioSupported,
  mapAmbientPreset,
  readStoredAmbientConfig,
  writeAmbientConfig,
  type AmbientConfig,
  type AmbientId,
} from '../lib/ambientAudio';
import { subscribeAgentCues } from '../lib/agentSounds';
import { CloseIcon, MusicIcon, PlayIcon } from './icons';

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function Icon({ size = 18, children, ...rest }: IconProps & { children: ReactNode }) {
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
      {...rest}
    >
      {children}
    </svg>
  );
}

const PauseIcon = (p: IconProps) => (
  <Icon {...p}>
    <rect x="6.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
    <rect x="13.5" y="5" width="4" height="14" rx="1" fill="currentColor" stroke="none" />
  </Icon>
);

const PrevIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M18.5 6.2v11.6L9.5 12l9-5.8Z" fill="currentColor" stroke="none" />
    <path d="M6 6v12" strokeWidth={2.2} />
  </Icon>
);

const NextIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M5.5 6.2v11.6L14.5 12l-9-5.8Z" fill="currentColor" stroke="none" />
    <path d="M18 6v12" strokeWidth={2.2} />
  </Icon>
);

const VolumeIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M4 9.5h3.2L12 5.5v13l-4.8-4H4a1 1 0 0 1-1-1v-3a1 1 0 0 1 1-1Z" />
    <path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11" />
  </Icon>
);

const ExternalIcon = (p: IconProps) => (
  <Icon {...p}>
    <path d="M8 16 16 8M9.5 8H16v6.5" />
  </Icon>
);

const ROW_BTN =
  'inline-flex min-h-7 items-center gap-1 rounded-md px-1.5 text-[11.5px] font-semibold text-[#d9c8a6] transition-colors hover:bg-white/10 hover:text-[#ffe2a8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873]';

const INPUT_CLASS =
  'h-10 min-w-0 flex-1 rounded-lg border-[1.5px] border-[#6b5138] bg-[#1a1410] px-2.5 text-[13px] text-[#f5ead2] placeholder:text-[#8f7d66] focus-visible:border-[#ffd873] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873]';

type Phase = 'idle' | 'loading' | 'ready' | 'error';

export function MusicPlayer() {
  const open = useMusicOpen();
  const [initial] = useState(readStoredMusic);
  const [source, setSource] = useState<MusicSource | null>(initial?.source ?? null);
  const [volume, setVolumeState] = useState(initial?.volume ?? DEFAULT_VOLUME);
  const [input, setInput] = useState('');
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');
  const [playing, setPlaying] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [track, setTrack] = useState<{ title: string; author: string } | null>(null);
  const [embedActive, setEmbedActive] = useState(false);
  const [playlist, setPlaylist] = useState<{ ids: string[]; index: number } | null>(null);
  const [titles, setTitles] = useState<Record<string, string>>({});

  const hostRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YtPlayer | null>(null);
  const pollRef = useRef<number | null>(null);
  // Incremented on every teardown; async continuations bail when it changes.
  const tokenRef = useRef(0);
  const volumeRef = useRef(initial?.volume ?? DEFAULT_VOLUME);
  const titlesRef = useRef<Record<string, string>>({});
  const titleAttemptsRef = useRef<Set<string>>(new Set());

  /** Resolve playlist entry titles from YouTube oEmbed (only after playback starts). */
  function ensureTitles(ids: string[]) {
    const todo: string[] = [];
    for (const id of ids) {
      if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(id)) continue;
      if (titlesRef.current[id] || titleAttemptsRef.current.has(id)) continue;
      titleAttemptsRef.current.add(id);
      todo.push(id);
      if (todo.length >= 8) break;
    }
    for (const id of todo) {
      fetch(youtubeOEmbedUrl(id), { headers: { Accept: 'application/json' } })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: unknown) => {
          const raw = (data as { title?: unknown } | null)?.title;
          const found = typeof raw === 'string' ? raw.trim() : '';
          if (!found) return;
          titlesRef.current[id] = found;
          setTitles((prev) => (prev[id] === found ? prev : { ...prev, [id]: found }));
        })
        .catch(() => {
          /* list falls back to "Track N" */
        });
    }
  }

  const teardown = useCallback(() => {
    tokenRef.current += 1;
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
    const player = playerRef.current;
    playerRef.current = null;
    if (player) {
      try {
        player.destroy();
      } catch {
        /* already detached */
      }
    }
    hostRef.current?.replaceChildren();
  }, []);

  // Escape closes the music panel first, unless a layer above it is open.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const s = getState();
      if (s.galleryOpen || s.helpOpen || s.projectsOpen || s.rosterOpen) return;
      e.stopImmediatePropagation();
      setMusicOpen(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  useEffect(() => teardown, [teardown]);

  async function startPlayback(src: MusicSource) {
    const host = hostRef.current;
    if (!host) return;
    teardown();
    const token = tokenRef.current;
    // YT.Player replaces the element it is given, so hand it a fresh child.
    const mount = document.createElement('div');
    host.replaceChildren(mount);

    setPhase('loading');
    setNotice(null);
    setTrack(null);
    setPlaylist(null);
    setPlaying(false);
    setBuffering(false);

    let api;
    try {
      api = await loadYouTubeApi();
    } catch (err) {
      if (tokenRef.current !== token) return;
      setPhase('error');
      setNotice(err instanceof Error ? err.message : 'Could not load the YouTube player.');
      return;
    }
    if (tokenRef.current !== token) return;

    const syncPlaylist = () => {
      const current = playerRef.current;
      if (!current) return;
      try {
        const ids = typeof current.getPlaylist === 'function' ? current.getPlaylist() : null;
        const idx = typeof current.getPlaylistIndex === 'function' ? current.getPlaylistIndex() : -1;
        if (!ids || ids.length === 0) return;
        const index = idx >= 0 && idx < ids.length ? idx : 0;
        setPlaylist((prev) =>
          prev && prev.ids.length === ids.length && prev.index === index && prev.ids.every((v, i) => v === ids[i])
            ? prev
            : { ids: ids.slice(), index },
        );
        ensureTitles(ids);
      } catch {
        /* player mid-transition */
      }
    };

    const syncTrack = () => {
      const current = playerRef.current;
      if (!current) return;
      try {
        const data = current.getVideoData();
        const title = data.title?.trim();
        if (title) {
          const author = data.author?.trim() ?? '';
          setTrack((prev) => (prev && prev.title === title && prev.author === author ? prev : { title, author }));
          if (data.video_id && /^[A-Za-z0-9_-]{11}$/.test(data.video_id)) {
            titlesRef.current[data.video_id] = title;
            setTitles((prev) => (prev[data.video_id!] === title ? prev : { ...prev, [data.video_id!]: title }));
          }
        }
      } catch {
        /* player destroyed mid-poll */
      }
      syncPlaylist();
    };

    let ready = false;
    const readyTimer = window.setTimeout(() => {
      if (tokenRef.current !== token || ready) return;
      setPhase('error');
      setNotice('The YouTube player did not start. Press play to try again.');
      teardown();
    }, 9000);
    try {
      const player = new api.Player(mount, {
        ...playerConfigFor(src, window.location.origin),
        events: {
          onReady: (e) => {
            if (tokenRef.current !== token) return;
            ready = true;
            window.clearTimeout(readyTimer);
            playerRef.current = e.target;
            const frame = e.target.getIframe?.();
            if (frame) {
              frame.tabIndex = -1;
              frame.setAttribute('aria-hidden', 'true');
            }
            try {
              e.target.setVolume(volumeRef.current);
            } catch {
              /* ignore */
            }
            setPhase('ready');
            syncTrack();
            try {
              e.target.playVideo();
            } catch {
              /* autoplay may still need a click — the play button stays available */
            }
            pollRef.current = window.setInterval(syncTrack, 700);
          },
          onStateChange: (e) => {
            if (tokenRef.current !== token) return;
            if (e.data === YT_STATE.PLAYING) {
              setPlaying(true);
              setBuffering(false);
              setPhase('ready');
              setNotice(null);
            } else if (e.data === YT_STATE.BUFFERING) {
              setBuffering(true);
            } else {
              setPlaying(false);
              setBuffering(false);
            }
          },
          onError: (e) => {
            if (tokenRef.current !== token) return;
            window.clearTimeout(readyTimer);
            setNotice(playerErrorText(e.data));
            setPlaying(false);
            setBuffering(false);
          },
        },
      });
      if (tokenRef.current !== token) {
        window.clearTimeout(readyTimer);
        try {
          player.destroy();
        } catch {
          /* ignore */
        }
        return;
      }
      playerRef.current = player;
    } catch {
      window.clearTimeout(readyTimer);
      if (tokenRef.current !== token) return;
      setPhase('error');
      setNotice('The YouTube player could not start. Try again.');
    }
  }

  function persist(src: MusicSource | null, vol: number) {
    writeStoredMusic(src ? { source: src, volume: vol } : null);
  }

  function onToggle() {
    if (!source || phase === 'loading') return;
    const player = playerRef.current;
    if (!player || phase === 'idle' || phase === 'error') {
      void startPlayback(source);
      return;
    }
    if (playing || buffering) {
      try {
        player.pauseVideo();
      } catch {
        /* ignore */
      }
      setPlaying(false);
      setBuffering(false);
    } else {
      try {
        player.playVideo();
      } catch {
        /* ignore */
      }
    }
  }

  function onSkip(direction: 1 | -1) {
    const player = playerRef.current;
    if (!player || !source || source.provider !== 'youtube' || source.kind !== 'playlist' || phase !== 'ready') return;
    try {
      if (direction === 1) player.nextVideo();
      else player.previousVideo();
    } catch {
      /* ignore */
    }
  }

  function selectTrack(index: number) {
    const player = playerRef.current;
    if (!player || !source || source.provider !== 'youtube') return;
    if (typeof player.playVideoAt !== 'function') return;
    try {
      player.playVideoAt(index);
      setPlaylist((prev) => (prev && prev.index !== index ? { ...prev, index } : prev));
      setNotice(null);
    } catch {
      /* ignore */
    }
  }

  function onVolume(next: number) {
    if (!Number.isFinite(next)) return;
    const v = Math.min(100, Math.max(0, Math.round(next)));
    setVolumeState(v);
    volumeRef.current = v;
    if (source) persist(source, v);
    const player = playerRef.current;
    if (player) {
      try {
        player.setVolume(v);
      } catch {
        /* ignore */
      }
    }
  }

  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = parseMusicInput(input);
    if (!parsed) {
      setFormError(
        "That link isn't supported. Try YouTube, Spotify, Apple Music, SoundCloud, Deezer — or a direct audio file (.mp3, .m4a…).",
      );
      return;
    }
    setFormError(null);
    setEditing(false);
    setInput('');
    setSource(parsed);
    persist(parsed, volume);
    setEmbedActive(false);
    setPlaylist(null);
    setTrack(null);
    setNotice(null);
    setPlaying(false);
    setBuffering(false);
    if (parsed.provider === 'youtube') {
      void startPlayback(parsed);
    } else {
      teardown();
      setPhase('idle');
    }
  }

  function onRemove() {
    teardown();
    setSource(null);
    setEditing(false);
    setInput('');
    setFormError(null);
    setPhase('idle');
    setPlaying(false);
    setBuffering(false);
    setNotice(null);
    setTrack(null);
    setEmbedActive(false);
    setPlaylist(null);
    writeStoredMusic(null);
  }

  const loading = phase === 'loading';
  const showPause = playing || buffering;
  const isYouTube = source?.provider === 'youtube';
  const canSkip = phase === 'ready' && source?.provider === 'youtube' && source.kind === 'playlist';
  const provider = source ? providerLabel(source.provider) : '';

  const title = !isYouTube
    ? (source ? sourceDisplayLabel(source) : '')
    : phase === 'error'
      ? 'YouTube is not playing'
      : phase === 'loading'
        ? 'Connecting to YouTube…'
        : (track?.title ?? (source?.kind === 'video' ? 'Your YouTube video' : 'Your YouTube playlist'));

  const subtitle = !isYouTube
    ? embedActive
      ? `Use the ${provider} player below to play`
      : 'Press play to load the player'
    : phase === 'loading'
      ? 'Tuning in…'
      : phase === 'error'
        ? 'Player unavailable'
        : buffering
          ? 'Buffering…'
          : playing
            ? track?.author || 'Now playing'
            : track
              ? track.author
                ? `${track.author} · Paused`
                : 'Paused'
              : 'Press play to start';

  const dotClass = !isYouTube
    ? embedActive
      ? 'bg-[#7cc36b]'
      : 'bg-[#8a7a66]'
    : playing
      ? 'bg-[#7cc36b]'
      : phase === 'error'
        ? 'bg-[#f0707f]'
        : loading || buffering
          ? 'bg-[#f6b24a]'
          : 'bg-[#8a7a66]';

  /* ---------------- Ambient soundscape mixer ---------------- */

  const currentMapId = useApp((s) => s.currentMapId);
  const [ambient, setAmbient] = useState<AmbientConfig>(() => {
    const stored = readStoredAmbientConfig();
    return stored ?? applyAmbientPreset(defaultAmbientConfig(), mapAmbientPreset(getState().currentMapId));
  });
  const [audioStatus, setAudioStatus] = useState(() => ({
    started: false,
    running: false,
    supported: isAmbientAudioSupported(),
  }));
  const engineRef = useRef<AmbientEngine | null>(null);
  const ambientRef = useRef(ambient);
  ambientRef.current = ambient;
  const lastMapRef = useRef<string | null>(getState().currentMapId);

  useEffect(() => {
    const engine = new AmbientEngine(ambientRef.current, () => {
      const s = engineRef.current?.getState();
      if (!s) return;
      setAudioStatus((prev) =>
        prev.started === s.started && prev.running === s.running && prev.supported === s.supported
          ? prev
          : { started: s.started, running: s.running, supported: s.supported },
      );
    });
    engineRef.current = engine;
    // Persist the effective first-run mix so a refresh always restores exactly what is shown.
    writeAmbientConfig(ambientRef.current);
    const offCues = subscribeAgentCues((cue) => engineRef.current?.cueAgent(cue));
    // Browsers only allow audio after a user gesture. Any click, tap or key press
    // anywhere on the page starts (or resumes) the garden sound, not just the mixer controls.
    const tryStartAudio = () => {
      if (!hasEnabledAmbient(ambientRef.current)) return;
      if (engineRef.current?.getState().running) return;
      engineRef.current?.resume();
    };
    window.addEventListener('pointerdown', tryStartAudio, { capture: true, passive: true });
    window.addEventListener('touchstart', tryStartAudio, { capture: true, passive: true });
    window.addEventListener('click', tryStartAudio, { capture: true });
    window.addEventListener('keydown', tryStartAudio, { capture: true });
    const onVisibility = () => {
      if (document.visibilityState === 'visible') tryStartAudio();
    };
    document.addEventListener('visibilitychange', onVisibility);
    try {
      const activation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
      if (activation?.hasBeenActive) tryStartAudio();
    } catch {
      /* older browsers */
    }
    return () => {
      offCues();
      window.removeEventListener('pointerdown', tryStartAudio, { capture: true });
      window.removeEventListener('touchstart', tryStartAudio, { capture: true });
      window.removeEventListener('click', tryStartAudio, { capture: true });
      window.removeEventListener('keydown', tryStartAudio, { capture: true });
      document.removeEventListener('visibilitychange', onVisibility);
      engineRef.current = null;
      engine.dispose();
    };
  }, []);

  // Each map has an internal default preset; follow it only while the user hasn't customised the mix.
  useEffect(() => {
    const prevMap = lastMapRef.current;
    if (!currentMapId || prevMap === currentMapId) return;
    lastMapRef.current = currentMapId;
    const prevPreset = mapAmbientPreset(prevMap);
    const nextPreset = mapAmbientPreset(currentMapId);
    if (prevPreset === nextPreset) return;
    const current = ambientRef.current;
    if (activePresetId(current) !== prevPreset) return;
    const next = applyAmbientPreset(current, nextPreset);
    ambientRef.current = next;
    setAmbient(next);
    writeAmbientConfig(next);
    const engine = engineRef.current;
    if (engine) {
      for (const id of AMBIENT_IDS) {
        engine.setVolume(id, next.sounds[id].volume);
        engine.setEnabled(id, next.sounds[id].enabled);
      }
    }
  }, [currentMapId]);

  function commitAmbient(next: AmbientConfig) {
    ambientRef.current = next;
    setAmbient(next);
    writeAmbientConfig(next);
  }

  // Any control interaction in the mixer counts as the gesture that starts audio.
  function resumeAmbientIfNeeded(next: AmbientConfig) {
    if (hasEnabledAmbient(next)) engineRef.current?.resume();
  }

  function onAmbientToggle(id: AmbientId) {
    const enabled = !ambient.sounds[id].enabled;
    const next: AmbientConfig = {
      ...ambient,
      sounds: { ...ambient.sounds, [id]: { ...ambient.sounds[id], enabled } },
    };
    commitAmbient(next);
    engineRef.current?.setEnabled(id, enabled);
    resumeAmbientIfNeeded(next);
  }

  function onAmbientVolume(id: AmbientId, value: number) {
    const volume = clampVolume(value, ambient.sounds[id].volume);
    const next: AmbientConfig = {
      ...ambient,
      sounds: { ...ambient.sounds, [id]: { ...ambient.sounds[id], volume } },
    };
    commitAmbient(next);
    engineRef.current?.setVolume(id, volume);
    resumeAmbientIfNeeded(next);
  }

  function onAmbientMaster(value: number) {
    const next: AmbientConfig = { ...ambient, master: clampVolume(value, ambient.master) };
    commitAmbient(next);
    engineRef.current?.setMaster(next.master);
    resumeAmbientIfNeeded(next);
  }

  function onAmbientPreset(presetId: string) {
    const next = applyAmbientPreset(ambient, presetId);
    commitAmbient(next);
    const engine = engineRef.current;
    if (engine) {
      for (const id of AMBIENT_IDS) {
        engine.setVolume(id, next.sounds[id].volume);
        engine.setEnabled(id, next.sounds[id].enabled);
      }
    }
    resumeAmbientIfNeeded(next);
  }

  function onAgentsToggle() {
    const next: AmbientConfig = { ...ambient, agents: { ...ambient.agents, enabled: !ambient.agents.enabled } };
    commitAmbient(next);
    engineRef.current?.setAgentsEnabled(next.agents.enabled);
    resumeAmbientIfNeeded(next);
  }

  function onAgentsVolume(value: number) {
    const volume = clampVolume(value, ambient.agents.volume);
    const next: AmbientConfig = { ...ambient, agents: { ...ambient.agents, volume } };
    commitAmbient(next);
    engineRef.current?.setAgentsVolume(volume);
    resumeAmbientIfNeeded(next);
  }

  const anyAmbientEnabled = hasEnabledAmbient(ambient);
  const ambientPaused = anyAmbientEnabled && (!audioStatus.started || !audioStatus.running);
  const presetActive = activePresetId(ambient);

  function ambientSection() {
    return (
      <section
        aria-labelledby="ambient-heading"
        className="border-t border-[#6b5138]/60 bg-black/10 px-4 py-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
          <h3 id="ambient-heading" className="font-pixel text-[15px] leading-none text-[#ffd27a]">
            Ambient sounds
          </h3>
          <span className="text-[10.5px] text-[#a4927a]">Synthesized live — no downloads</span>
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {AMBIENT_PRESETS.map((preset) => {
            const active = presetActive === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={active}
                onClick={() => onAmbientPreset(preset.id)}
                className={`min-h-7 rounded-md border px-2 text-[11px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873] ${
                  active
                    ? 'border-[#ffd873] bg-[#f6b24a]/20 text-[#ffe2a8]'
                    : 'border-[#6b5138] bg-[#1a1410]/60 text-[#d9c8a6] hover:border-[#8d6d4c] hover:text-[#ffe2a8]'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {!audioStatus.supported ? (
          <p className="mt-2 rounded-lg border border-[#6b5138] bg-[#1a1410]/60 px-2.5 py-1.5 text-[11px] leading-snug text-[#c9b593]">
            This browser can’t play live audio. Your choices will still be remembered.
          </p>
        ) : ambientPaused ? (
          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#f6b24a]/45 bg-[#f6b24a]/10 px-2.5 py-1.5">
            <span className="text-[11px] leading-snug text-[#ffe2a8]">
              Sounds are on — click anywhere to start audio.
            </span>
            <button
              type="button"
              onClick={() => engineRef.current?.resume()}
              className="min-h-7 shrink-0 rounded-md border-2 border-[#7c4a12] bg-gradient-to-b from-[#ffc568] to-[#f2a63a] px-2.5 text-[11.5px] font-bold text-[#2b1a08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873]"
            >
              Start
            </button>
          </div>
        ) : null}

        <div className="mt-2.5 space-y-1">
          {AMBIENT_SOUNDS.map((sound) => {
            const st = ambient.sounds[sound.id];
            const labelId = `ambient-label-${sound.id}`;
            return (
              <div
                key={sound.id}
                className="grid grid-cols-[64px_44px_minmax(0,1fr)_22px] items-center gap-x-2"
              >
                <span id={labelId} className="truncate text-[12px] font-semibold text-[#e6d8bf]">
                  {sound.label}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={st.enabled}
                  aria-labelledby={labelId}
                  onClick={() => onAmbientToggle(sound.id)}
                  className={`relative inline-flex h-7 w-11 shrink-0 items-center rounded-full border-2 px-0.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873] ${
                    st.enabled ? 'border-[#ffd873] bg-[#f6b24a]' : 'border-[#6b5138] bg-[#1a1410]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`block h-4 w-4 rounded-full transition-transform ${
                      st.enabled ? 'translate-x-5 bg-[#2b1a08]' : 'translate-x-0 bg-[#d9c8a6]'
                    }`}
                  />
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={st.volume}
                  onChange={(e) => onAmbientVolume(sound.id, e.target.valueAsNumber)}
                  aria-label={`${sound.label} volume`}
                  title={`${sound.label} volume ${st.volume}%`}
                  className="h-6 min-w-0 w-full cursor-pointer accent-[#f6b24a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873]"
                />
                <span className="w-[22px] text-right text-[10.5px] tabular-nums text-[#a4927a]" aria-hidden="true">
                  {st.volume}
                </span>
              </div>
            );
          })}
        </div>

        <div className="mt-2.5 border-t border-[#6b5138]/50 pt-2">
          <div className="grid grid-cols-[72px_44px_minmax(0,1fr)_22px] items-center gap-x-2">
            <span id="agents-label" className="truncate text-[12px] font-semibold text-[#e6d8bf]" title="Footsteps, work taps and soft snores">
              Garden life
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={ambient.agents.enabled}
              aria-labelledby="agents-label"
              onClick={onAgentsToggle}
              className={`relative inline-flex h-7 w-11 shrink-0 items-center rounded-full border-2 px-0.5 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873] ${
                ambient.agents.enabled ? 'border-[#ffd873] bg-[#f6b24a]' : 'border-[#6b5138] bg-[#1a1410]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`block h-4 w-4 rounded-full transition-transform ${
                  ambient.agents.enabled ? 'translate-x-5 bg-[#2b1a08]' : 'translate-x-0 bg-[#d9c8a6]'
                }`}
              />
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={ambient.agents.volume}
              onChange={(e) => onAgentsVolume(e.target.valueAsNumber)}
              aria-label="Garden life volume"
              title={`Garden life volume ${ambient.agents.volume}%`}
              className="h-6 min-w-0 w-full cursor-pointer accent-[#f6b24a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873]"
            />
            <span className="w-[22px] text-right text-[10.5px] tabular-nums text-[#a4927a]" aria-hidden="true">
              {ambient.agents.volume}
            </span>
          </div>
          <p className="mt-1 text-[10.5px] leading-snug text-[#a4927a]">
            Footsteps, work taps and soft snores — soft by default.
          </p>
        </div>

        <div className="mt-2.5 flex items-center gap-2 border-t border-[#6b5138]/50 pt-2.5">
          <VolumeIcon size={15} className="shrink-0 text-[#b9a688]" />
          <span className="shrink-0 text-[11.5px] font-semibold text-[#d9c8a6]">Master</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={ambient.master}
            onChange={(e) => onAmbientMaster(e.target.valueAsNumber)}
            aria-label="Ambient master volume"
            title={`Ambient master volume ${ambient.master}%`}
            className="h-6 min-w-0 flex-1 cursor-pointer accent-[#f6b24a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873]"
          />
          <span className="w-6 shrink-0 text-right text-[10.5px] tabular-nums text-[#a4927a]" aria-hidden="true">
            {ambient.master}
          </span>
        </div>
      </section>
    );
  }

  function playlistForm(mode: 'new' | 'change') {
    return (
      <form className="mt-3" onSubmit={onSave} noValidate>
        <label htmlFor="music-input" className="sr-only">
          Music playlist, track or video link
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id="music-input"
            className={INPUT_CLASS}
            value={input}
            onChange={(e) => {
              setInput(e.target.value);
              if (formError) setFormError(null);
            }}
            placeholder="YouTube, Spotify, Apple Music link…"
            autoComplete="off"
            spellCheck={false}
            inputMode="url"
            aria-invalid={formError ? true : undefined}
            aria-describedby={formError ? 'music-error' : 'music-note'}
            autoFocus={mode === 'change'}
          />
          <button type="submit" className="btn btn-primary shrink-0" disabled={!input.trim() || loading}>
            <PlayIcon size={14} />
            Play
          </button>
        </div>
        {formError ? (
          <p id="music-error" role="alert" className="mt-2 text-[11.5px] leading-snug text-[#ffb199]">
            {formError}
          </p>
        ) : null}
        <p id="music-note" className="mt-2 text-[11px] leading-snug text-[#a4927a]">
          {mode === 'new'
            ? 'Paste a YouTube, Spotify, Apple Music, SoundCloud, Deezer or direct audio link. Playlists get a track list; players only load after you press play.'
            : 'Saving a new link replaces the current music. Nothing new loads until you press play.'}
        </p>
        {mode === 'change' ? (
          <button
            type="button"
            className={`${ROW_BTN} mt-2 hover:bg-transparent hover:underline`}
            onClick={() => {
              setEditing(false);
              setFormError(null);
              setInput('');
            }}
          >
            Cancel
          </button>
        ) : null}
      </form>
    );
  }

  function externalPlayer(src: MusicSource) {
    const label = providerLabel(src.provider);
    const display = sourceDisplayLabel(src);
    const embed = embedFor(src);
    const isAudio = src.provider === 'audio';
    return (
      <>
        <div className="px-4 pb-3 pt-3.5">
          <div className="flex items-center gap-2.5">
            <span
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[9px] border-2 border-[#6b5138] bg-[#1a1410] text-[#f6b24a]"
              aria-hidden="true"
            >
              <MusicIcon size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-semibold leading-snug text-[#ffe2a8]" title={display}>
                {display}
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#b9a688]">
                <span
                  className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${embedActive ? 'bg-[#7cc36b]' : 'bg-[#8a7a66]'}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">
                  {embedActive
                    ? isAudio
                      ? 'Audio player ready'
                      : `Loaded in the ${label} player`
                    : `Press play to load the ${label} player`}
                </span>
              </div>
            </div>
          </div>

          {!embedActive ? (
            <div className="mt-3">
              <button type="button" className="btn btn-primary w-full" onClick={() => setEmbedActive(true)}>
                <PlayIcon size={14} />
                {isAudio ? 'Load audio player' : `Load ${label} player`}
              </button>
              <p className="mt-2 text-[11px] leading-snug text-[#a4927a]">
                {isAudio
                  ? 'Nothing is fetched from that link until you press play.'
                  : src.kind === 'playlist' || src.kind === 'album'
                    ? `Nothing loads from ${label} until you press play. Pick any track in its player once it opens.`
                    : `Nothing loads from ${label} until you press play.`}
              </p>
            </div>
          ) : isAudio ? (
            <>
              <audio
                controls
                autoPlay
                preload="auto"
                src={src.url}
                className="mt-3 w-full"
                aria-label={`Audio player: ${display}`}
              />
              <p className="mt-2 text-[11px] leading-snug text-[#a4927a]">
                Playing your direct audio link with the browser&rsquo;s built-in player.
              </p>
            </>
          ) : embed ? (
            <>
              <iframe
                key={embed.src}
                src={embed.src}
                height={embed.height}
                className="mt-3 w-full overflow-hidden rounded-xl border border-[#6b5138]/60 bg-[#12100e]"
                title={`${label} player`}
                allow={embed.allow}
                referrerPolicy="strict-origin-when-cross-origin"
              />
              <p className="mt-2 text-[11px] leading-snug text-[#a4927a]">
                {src.kind === 'playlist' || src.kind === 'album'
                  ? `Pick any track in the ${label} player above — play, pause and volume live there too.`
                  : `Play, pause and volume live in the ${label} player above.`}
              </p>
            </>
          ) : null}
        </div>

        <footer className="flex items-center justify-between gap-2 border-t border-[#6b5138]/60 py-1 pl-2 pr-1.5">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              className={ROW_BTN}
              onClick={() => {
                setFormError(null);
                setInput('');
                setEditing(true);
                setEmbedActive(false);
              }}
            >
              Change music
            </button>
            <button type="button" className={ROW_BTN} onClick={onRemove}>
              Remove
            </button>
          </div>
          {!isAudio ? (
            <a
              className={ROW_BTN}
              href={src.url}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open this ${src.kind} on ${label}`}
              title={`Open on ${label}`}
            >
              {label}
              <ExternalIcon size={12} />
            </a>
          ) : null}
        </footer>
      </>
    );
  }

  return (
    <>
      {/* Hidden host for YouTube's audio-only iframe. Kept mounted while open/closed so playback survives. */}
      <div
        ref={hostRef}
        className="pointer-events-none fixed left-0 top-0 z-0 h-px w-px overflow-hidden opacity-0"
        aria-hidden="true"
      />

      {open ? (
        <aside
          id="music-panel"
          className="panel fixed right-2.5 top-[64px] z-40 flex max-h-[calc(100dvh-76px)] w-[min(92vw,320px)] flex-col overflow-hidden sm:right-4 sm:top-[72px] sm:max-h-[calc(100dvh-88px)]"
          role="dialog"
          aria-label="Garden radio"
        >
          <header className="flex shrink-0 items-center justify-between gap-2 border-b border-[#6b5138]/60 py-2 pl-4 pr-2">
            <h2 className="font-pixel flex items-center gap-1.5 text-[18px] leading-none text-[#ffd27a]">
              <MusicIcon size={15} className="text-[#f6b24a]" />
              Garden radio
            </h2>
            <button
              type="button"
              className="btn btn-icon shrink-0"
              onClick={() => setMusicOpen(false)}
              aria-label="Close garden radio"
            >
              <CloseIcon size={17} />
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          {!source ? (
            <div className="px-4 py-3">
              <p className="text-[12.5px] leading-relaxed text-[#e6d8bf]">
                Paste a YouTube, Spotify, Apple Music, SoundCloud or Deezer link — or a direct audio file — and it
                plays in the background while you garden.
              </p>
              {playlistForm('new')}
            </div>
          ) : editing ? (
            <div className="px-4 py-3">
              <p className="text-[12.5px] leading-relaxed text-[#e6d8bf]">Paste a new music link.</p>
              {playlistForm('change')}
            </div>
          ) : source.provider !== 'youtube' ? (
            externalPlayer(source)
          ) : (
            <>
              <div className="px-4 pb-3 pt-3.5">
                <div className="flex items-center gap-2.5">
                  <span
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-[9px] border-2 border-[#6b5138] bg-[#1a1410] text-[#f6b24a]"
                    aria-hidden="true"
                  >
                    <MusicIcon size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold leading-snug text-[#ffe2a8]" title={title}>
                      {title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[#b9a688]" title={subtitle}>
                      <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${dotClass}`} aria-hidden="true" />
                      <span className="min-w-0 truncate">{subtitle}</span>
                    </div>
                  </div>
                </div>

                {notice ? (
                  <p
                    role="status"
                    className="mt-2.5 rounded-lg border border-[#f0707f]/45 bg-[#f0707f]/10 px-2.5 py-1.5 text-[11.5px] leading-snug text-[#ffc2b5]"
                  >
                    {notice}
                  </p>
                ) : null}

                <div className="mt-3 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    className="btn btn-icon shrink-0"
                    onClick={() => onSkip(-1)}
                    disabled={!canSkip}
                    aria-label="Previous track"
                    title="Previous track"
                  >
                    <PrevIcon size={16} />
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-icon shrink-0"
                    onClick={onToggle}
                    disabled={loading}
                    aria-label={showPause ? 'Pause' : 'Play'}
                    title={showPause ? 'Pause' : 'Play'}
                  >
                    {showPause ? <PauseIcon size={17} /> : <PlayIcon size={15} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-icon shrink-0"
                    onClick={() => onSkip(1)}
                    disabled={!canSkip}
                    aria-label="Next track"
                    title="Next track"
                  >
                    <NextIcon size={16} />
                  </button>
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <VolumeIcon size={16} className="shrink-0 text-[#b9a688]" />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={volume}
                    onChange={(e) => onVolume(e.target.valueAsNumber)}
                    className="h-6 min-w-0 flex-1 cursor-pointer accent-[#f6b24a] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ffd873]"
                    aria-label="Volume"
                    title={`Volume ${volume}%`}
                  />
                  <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-[#a4927a]" aria-hidden="true">
                    {volume}
                  </span>
                </div>

                {playlist && playlist.ids.length > 1 ? (
                  <div className="mt-3 border-t border-[#6b5138]/50 pt-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-bold uppercase tracking-[0.11em] text-[#c9b89a]">
                        Tracks
                      </span>
                      <span className="text-[10.5px] tabular-nums text-[#a4927a]">
                        {Math.min(playlist.index + 1, playlist.ids.length)} / {playlist.ids.length}
                      </span>
                    </div>
                    <ol
                      className="mt-1.5 max-h-[188px] space-y-0.5 overflow-y-auto overscroll-contain pr-1"
                      aria-label="Playlist tracks"
                    >
                      {playlist.ids.slice(0, 200).map((vid, i) => {
                        const active = i === playlist.index;
                        const labelText = titles[vid] || `Track ${i + 1}`;
                        return (
                          <li key={`${vid}-${i}`}>
                            <button
                              type="button"
                              onClick={() => selectTrack(i)}
                              aria-current={active ? 'true' : undefined}
                              aria-label={`${active ? 'Now playing' : 'Play'} track ${i + 1}${titles[vid] ? `: ${titles[vid]}` : ''}`}
                              title={titles[vid] ?? `Track ${i + 1}`}
                              className={`flex min-h-7 w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[11.5px] leading-snug transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#ffd873] ${
                                active
                                  ? 'bg-[#f6b24a]/20 font-semibold text-[#ffe2a8]'
                                  : 'text-[#d9c8a6] hover:bg-white/10 hover:text-[#ffe2a8]'
                              }`}
                            >
                              <span
                                className={`w-4 shrink-0 text-right tabular-nums ${active ? 'text-[#f6b24a]' : 'text-[#a4927a]'}`}
                                aria-hidden="true"
                              >
                                {active ? '♪' : i + 1}
                              </span>
                              <span className="min-w-0 flex-1 truncate">{labelText}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                ) : null}
              </div>

              <footer className="flex items-center justify-between gap-2 border-t border-[#6b5138]/60 py-1 pl-2 pr-1.5">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    className={ROW_BTN}
                    onClick={() => {
                      setFormError(null);
                      setInput('');
                      setEditing(true);
                    }}
                  >
                    Change music
                  </button>
                  <button type="button" className={ROW_BTN} onClick={onRemove}>
                    Remove
                  </button>
                </div>
                <a
                  className={ROW_BTN}
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open this ${source.kind} on YouTube`}
                  title="Open on YouTube"
                >
                  YouTube
                  <ExternalIcon size={12} />
                </a>
              </footer>
            </>
          )}
          {ambientSection()}
          </div>
        </aside>
      ) : null}
    </>
  );
}
