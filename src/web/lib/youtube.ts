import { useSyncExternalStore } from 'react';

/**
 * Garden radio helpers: parse music links for YouTube, Spotify, Apple Music,
 * SoundCloud, Deezer and direct audio files, build official embed URLs, persist
 * the opt-in player choice, and lazily load the YouTube IFrame Player API.
 */

export type MusicProvider = 'youtube' | 'spotify' | 'apple' | 'soundcloud' | 'deezer' | 'audio';
export type MusicKind = 'playlist' | 'video' | 'track' | 'album' | 'artist' | 'song' | 'audio';

export interface MusicSource {
  provider: MusicProvider;
  kind: MusicKind;
  /** YouTube: the playlist/video id. Other providers: canonical page URL (re-parsed on load). */
  id: string;
  /** Canonical external URL (always derived from provider + id, never raw input). */
  url: string;
  /** Official embed URL for iframe providers. */
  embedUrl?: string;
}

export interface StoredMusic {
  source: MusicSource;
  volume: number;
}

export const MUSIC_STORAGE_KEY = 'agent-garden:music';
export const DEFAULT_VOLUME = 70;
export const YT_PLAYER_API_SRC = 'https://www.youtube.com/iframe_api';

/** YouTube IFrame API player state values (stable across API versions). */
export const YT_STATE = {
  UNSTARTED: -1,
  ENDED: 0,
  PLAYING: 1,
  PAUSED: 2,
  BUFFERING: 3,
  CUED: 5,
} as const;

export const MUSIC_PROVIDERS: readonly MusicProvider[] = [
  'youtube',
  'spotify',
  'apple',
  'soundcloud',
  'deezer',
  'audio',
];

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
// Raw playlist IDs: PL…, RD… (incl. RDCLAK5uy_…), OLAK5uy_…, UU…, LL…, FL…, WL…
const PLAYLIST_ID_RE = /^(?:PL|RD|OLAK5uy_|UU|LL|FL|WL)[A-Za-z0-9_-]{8,}$/;
// `list=` query values are looser so unfamiliar playlist families still play.
const LIST_PARAM_RE = /^[A-Za-z0-9_-]{10,}$/;
const SAFE_PATH_SEGMENT_RE = /^[A-Za-z0-9._~%-]+$/;
const AUDIO_EXT_RE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac|weba)$/i;

function youtubePlaylistSource(id: string): MusicSource {
  return {
    provider: 'youtube',
    kind: 'playlist',
    id,
    url: `https://music.youtube.com/playlist?list=${encodeURIComponent(id)}`,
  };
}

function youtubeVideoSource(id: string): MusicSource {
  return {
    provider: 'youtube',
    kind: 'video',
    id,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
  };
}

function isYouTubeHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'youtube.com' ||
    h.endsWith('.youtube.com') ||
    h === 'youtu.be' ||
    h.endsWith('.youtu.be') ||
    h === 'youtube-nocookie.com' ||
    h.endsWith('.youtube-nocookie.com')
  );
}

/* ------------------------------------------------------------------ */
/*  Providers                                                          */
/* ------------------------------------------------------------------ */

const SPOTIFY_ID_RE = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_KINDS = new Set<MusicKind>(['playlist', 'track', 'album', 'artist']);

function spotifySource(kind: MusicKind, spotifyId: string): MusicSource {
  const page = `https://open.spotify.com/${kind}/${spotifyId}`;
  return {
    provider: 'spotify',
    kind,
    id: page,
    url: page,
    embedUrl: `https://open.spotify.com/embed/${kind}/${spotifyId}?utm_source=generator`,
  };
}

function parseSpotifyUri(text: string): MusicSource | null {
  const m = /^spotify:(playlist|track|album|artist):([A-Za-z0-9]{22})$/i.exec(text.split(/[?#]/)[0]);
  return m ? spotifySource(m[1].toLowerCase() as MusicKind, m[2]) : null;
}

function parseSpotifyUrl(url: URL): MusicSource | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'open.spotify.com' && host !== 'play.spotify.com' && host !== 'embed.spotify.com') return null;
  const segs = url.pathname.split('/').filter(Boolean);
  if (segs[0] === 'embed') segs.shift();
  if (segs[0] && /^intl-[a-z]{2}$/i.test(segs[0])) segs.shift();
  if (segs.length !== 2) return null;
  const kind = segs[0].toLowerCase() as MusicKind;
  if (!SPOTIFY_KINDS.has(kind)) return null;
  if (!SPOTIFY_ID_RE.test(segs[1])) return null;
  return spotifySource(kind, segs[1]);
}

const APPLE_KINDS = new Set<MusicKind>(['playlist', 'album', 'song']);

function parseAppleUrl(url: URL): MusicSource | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'music.apple.com' && host !== 'embed.music.apple.com' && host !== 'geo.music.apple.com') return null;
  const segs = url.pathname.split('/').filter(Boolean);
  if (segs.length === 0) return null;
  let country = 'us';
  if (/^[a-z]{2}$/i.test(segs[0])) country = segs.shift()!.toLowerCase();
  if (segs.length !== 3) return null;
  const kind = segs[0].toLowerCase() as MusicKind;
  if (!APPLE_KINDS.has(kind)) return null;
  const [slug, itemId] = [segs[1], segs[2]];
  if (!SAFE_PATH_SEGMENT_RE.test(slug) || !SAFE_PATH_SEGMENT_RE.test(itemId)) return null;
  if (slug.length > 120 || itemId.length > 80) return null;
  const idOk = kind === 'playlist' ? /^pl\.[A-Za-z0-9._-]{4,}$/.test(itemId) : /^\d{6,15}$/.test(itemId);
  if (!idOk) return null;
  const track = url.searchParams.get('i');
  const suffix = kind !== 'playlist' && track && /^\d{6,15}$/.test(track) ? `?i=${track}` : '';
  const path = `${country}/${kind}/${slug}/${itemId}${suffix}`;
  const page = `https://music.apple.com/${path}`;
  return { provider: 'apple', kind: kind === 'song' ? 'song' : kind, id: page, url: page, embedUrl: `https://embed.music.apple.com/${path}` };
}

const SC_RESERVED = new Set([
  'discover', 'stream', 'you', 'search', 'upload', 'settings', 'notifications', 'messages',
  'terms-of-use', 'pages', 'mobile', 'stations', 'charts', 'people', 'tags', 'jobs', 'apps',
  'imprint', 'creators', 'artists', 'labels', 'features', 'stories', 'download', 'signup',
  'login', 'logout', 'connect', 'player', 'widget',
]);

function parseSoundCloudUrl(url: URL): MusicSource | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'soundcloud.com' && host !== 'www.soundcloud.com' && host !== 'm.soundcloud.com') return null;
  const segs = url.pathname.split('/').filter(Boolean);
  if (segs.length < 2 || segs.length > 3) return null;
  if (SC_RESERVED.has(segs[0].toLowerCase())) return null;
  if (!segs.every((s) => SAFE_PATH_SEGMENT_RE.test(s) && s.length <= 120)) return null;
  let kind: MusicKind = 'track';
  if (segs[1].toLowerCase() === 'sets') {
    if (segs.length !== 3) return null;
    kind = 'playlist';
  } else if (segs.length === 3 && !/^s-[A-Za-z0-9]+$/.test(segs[2])) {
    return null;
  } else if (segs.length > 3) {
    return null;
  }
  const page = `https://soundcloud.com/${segs.join('/')}`;
  const embed =
    `https://w.soundcloud.com/player/?url=${encodeURIComponent(page)}` +
    '&color=%23f6b24a&auto_play=true&hide_related=true&show_comments=false&show_user=true&show_reposts=false&visual=false&show_teaser=false';
  return { provider: 'soundcloud', kind, id: page, url: page, embedUrl: embed };
}

function parseDeezerUrl(url: URL): MusicSource | null {
  const host = url.hostname.toLowerCase();
  if (host !== 'deezer.com' && host !== 'www.deezer.com' && host !== 'm.deezer.com') return null;
  const segs = url.pathname.split('/').filter(Boolean);
  if (segs[0] && /^[a-z]{2}(-[a-z]{2})?$/i.test(segs[0])) segs.shift();
  if (segs.length !== 2) return null;
  const kind = segs[0].toLowerCase();
  if (kind !== 'track' && kind !== 'album' && kind !== 'playlist') return null;
  if (!/^\d{4,15}$/.test(segs[1])) return null;
  const page = `https://www.deezer.com/${kind}/${segs[1]}`;
  return {
    provider: 'deezer',
    kind,
    id: page,
    url: page,
    embedUrl: `https://widget.deezer.com/widget/dark/${kind}/${segs[1]}`,
  };
}

function parseAudioUrl(url: URL): MusicSource | null {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (!AUDIO_EXT_RE.test(url.pathname)) return null;
  url.hash = '';
  const href = url.href;
  return { provider: 'audio', kind: 'audio', id: href, url: href };
}

/**
 * Accepts links for YouTube (playlist/watch/music/shorts/youtu.be/raw IDs),
 * Spotify (web links, intl paths, embed links and `spotify:` URIs), Apple Music
 * (playlist/album/song), SoundCloud (track/set), Deezer (track/album/playlist)
 * and direct http(s) audio files (.mp3, .m4a, .ogg, .wav, .flac, …).
 * Returns null for anything else.
 */
export function parseMusicInput(raw: string): MusicSource | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^spotify:/i.test(text)) return parseSpotifyUri(text);
  if (VIDEO_ID_RE.test(text)) return youtubeVideoSource(text);
  if (PLAYLIST_ID_RE.test(text)) return youtubePlaylistSource(text);

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  if (isYouTubeHost(url.hostname)) {
    const list = url.searchParams.get('list');
    if (list && LIST_PARAM_RE.test(list)) return youtubePlaylistSource(list);
    let videoId: string | null = null;
    if (url.hostname.toLowerCase().endsWith('youtu.be')) {
      videoId = url.pathname.split('/').filter(Boolean)[0] ?? null;
    } else {
      const [, first, second] = url.pathname.split('/');
      if (first === 'watch') videoId = url.searchParams.get('v');
      else if (first === 'shorts' || first === 'embed' || first === 'live' || first === 'v') videoId = second ?? null;
    }
    return videoId && VIDEO_ID_RE.test(videoId) ? youtubeVideoSource(videoId) : null;
  }

  return (
    parseSpotifyUrl(url) ??
    parseAppleUrl(url) ??
    parseSoundCloudUrl(url) ??
    parseDeezerUrl(url) ??
    parseAudioUrl(url)
  );
}

/* ------------------------------------------------------------------ */
/*  Labels + embeds                                                    */
/* ------------------------------------------------------------------ */

export function providerLabel(provider: MusicProvider): string {
  switch (provider) {
    case 'youtube':
      return 'YouTube';
    case 'spotify':
      return 'Spotify';
    case 'apple':
      return 'Apple Music';
    case 'soundcloud':
      return 'SoundCloud';
    case 'deezer':
      return 'Deezer';
    default:
      return 'Audio';
  }
}

/** Human title used before a provider's own player reports metadata. */
export function sourceDisplayLabel(source: MusicSource): string {
  switch (source.provider) {
    case 'youtube':
      return source.kind === 'video' ? 'YouTube video' : 'YouTube playlist';
    case 'spotify':
      return `Spotify ${source.kind}`;
    case 'apple':
      return `Apple Music ${source.kind}`;
    case 'soundcloud':
      return source.kind === 'playlist' ? 'SoundCloud playlist' : 'SoundCloud track';
    case 'deezer':
      return `Deezer ${source.kind}`;
    default: {
      try {
        const u = new URL(source.url);
        const name = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '');
        return name || 'Audio file';
      } catch {
        return 'Audio file';
      }
    }
  }
}

export interface MusicEmbed {
  src: string;
  height: number;
  label: string;
  allow: string;
}

/** Official iframe player details for embeddable providers; null for YouTube/audio. */
export function embedFor(source: MusicSource): MusicEmbed | null {
  if (!source.embedUrl) return null;
  let height = 360;
  if (source.provider === 'spotify') {
    height = source.kind === 'track' ? 152 : source.kind === 'artist' ? 360 : 432;
  } else if (source.provider === 'apple') {
    height = source.kind === 'song' ? 175 : 450;
  } else if (source.provider === 'soundcloud') {
    height = source.kind === 'playlist' ? 320 : 166;
  } else if (source.provider === 'deezer') {
    height = source.kind === 'track' ? 120 : 300;
  }
  return {
    src: source.embedUrl,
    height,
    label: providerLabel(source.provider),
    allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture; clipboard-write',
  };
}

/* ------------------------------------------------------------------ */
/*  YouTube playback helpers                                           */
/* ------------------------------------------------------------------ */

export interface PlayerConfig {
  videoId?: string;
  playerVars: Record<string, string | number>;
}

/** Playlist playback loops the queue; single videos loop themselves. */
export function playerConfigFor(source: MusicSource, origin: string): PlayerConfig {
  const base = {
    autoplay: 1,
    controls: 0,
    disablekb: 1,
    playsinline: 1,
    modestbranding: 1,
    rel: 0,
    iv_load_policy: 3,
    fs: 0,
    origin,
  };
  return source.kind === 'playlist'
    ? { playerVars: { ...base, listType: 'playlist', list: source.id, loop: 1 } }
    : { videoId: source.id, playerVars: { ...base, loop: 1, playlist: source.id } };
}

export function playerErrorText(code: number): string {
  switch (code) {
    case 2:
      return 'YouTube says that link is invalid. Try another playlist.';
    case 5:
      return 'YouTube could not play this in the embedded player. Try again or pick another playlist.';
    case 100:
      return 'That video is unavailable — it may be private or removed.';
    case 101:
    case 150:
      return 'The owner does not allow this to play outside YouTube. Try another playlist.';
    default:
      return 'YouTube could not play this item. Try another playlist.';
  }
}

/** Public oEmbed endpoint (CORS-enabled) for playlist track titles; called only after play. */
export function youtubeOEmbedUrl(videoId: string): string {
  return `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`;
}

/* ------------------------------------------------------------------ */
/*  Official IFrame Player API — typed minimal surface                 */
/* ------------------------------------------------------------------ */

export interface YtPlayer {
  playVideo(): void;
  pauseVideo(): void;
  nextVideo(): void;
  previousVideo(): void;
  playVideoAt?(index: number): void;
  getPlaylist?(): string[] | null;
  getPlaylistIndex?(): number;
  setVolume(volume: number): void;
  getVideoData(): { title?: string; author?: string; video_id?: string };
  getIframe?(): HTMLIFrameElement;
  destroy(): void;
}

export interface YtPlayerConfig {
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YtPlayer }) => void;
    onStateChange?: (event: { target: YtPlayer; data: number }) => void;
    onError?: (event: { target: YtPlayer; data: number }) => void;
  };
}

export interface YouTubeApi {
  Player: new (element: HTMLElement | string, config: YtPlayerConfig) => YtPlayer;
}

declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let apiPromise: Promise<YouTubeApi> | null = null;

/**
 * Loads https://www.youtube.com/iframe_api on first call (only after the user
 * presses play). Failed loads reset so a later click can retry.
 */
export function loadYouTubeApi(): Promise<YouTubeApi> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise<YouTubeApi>((resolve, reject) => {
    const script = document.createElement('script');
    let settled = false;
    let watchdog: number | null = null;
    const finish = (error: Error | null, api?: YouTubeApi) => {
      if (settled) return;
      settled = true;
      if (watchdog !== null) window.clearTimeout(watchdog);
      if (error || !api) {
        apiPromise = null;
        script.remove();
        reject(error ?? new Error('The YouTube player did not start. Try again.'));
      } else {
        resolve(api);
      }
    };
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) finish(null, window.YT);
      else finish(new Error('The YouTube player did not start. Try again.'));
    };
    script.src = YT_PLAYER_API_SRC;
    script.async = true;
    script.onerror = () => finish(new Error('Could not reach YouTube. Check your connection and try again.'));
    watchdog = window.setTimeout(
      () => finish(new Error('YouTube took too long to respond. Check your connection and try again.')),
      10000,
    );
    document.head.appendChild(script);
  });
  return apiPromise;
}

/* ------------------------------------------------------------------ */
/*  Persistence                                                        */
/* ------------------------------------------------------------------ */

function clampVolume(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(0, Math.round(value)))
    : DEFAULT_VOLUME;
}

/** Validates untrusted localStorage data; the stored URL is ignored and re-derived. */
export function normalizeStoredMusic(data: unknown): StoredMusic | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as { source?: unknown; volume?: unknown };
  const src = record.source;
  if (!src || typeof src !== 'object') return null;
  const { provider, kind, id } = src as { provider?: unknown; kind?: unknown; id?: unknown };
  if (typeof id !== 'string') return null;
  let source: MusicSource | null = null;
  // Legacy entries (before multi-provider support) had no `provider` field.
  if (provider === undefined || provider === 'youtube') {
    if (kind === 'playlist' && LIST_PARAM_RE.test(id)) source = youtubePlaylistSource(id);
    else if (kind === 'video' && VIDEO_ID_RE.test(id)) source = youtubeVideoSource(id);
  } else if (typeof provider === 'string' && typeof kind === 'string') {
    const parsed = parseMusicInput(id);
    if (parsed && parsed.provider === provider && parsed.kind === kind) source = parsed;
  }
  if (!source) return null;
  return { source, volume: clampVolume(record.volume) };
}

export function readStoredMusic(): StoredMusic | null {
  try {
    const raw = window.localStorage.getItem(MUSIC_STORAGE_KEY);
    return raw ? normalizeStoredMusic(JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

export function writeStoredMusic(value: StoredMusic | null): void {
  try {
    if (!value) {
      window.localStorage.removeItem(MUSIC_STORAGE_KEY);
      return;
    }
    const payload = {
      source: { provider: value.source.provider, kind: value.source.kind, id: value.source.id },
      volume: clampVolume(value.volume),
    };
    window.localStorage.setItem(MUSIC_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Storage can be unavailable (private mode); playback still works for this visit.
  }
}

/* ------------------------------------------------------------------ */
/*  Panel open state (tiny external store shared with TopBar)          */
/* ------------------------------------------------------------------ */

let musicOpen = false;
const musicOpenListeners = new Set<() => void>();

export function setMusicOpen(open: boolean): void {
  if (musicOpen === open) return;
  musicOpen = open;
  for (const listener of musicOpenListeners) listener();
}

function subscribeMusicOpen(listener: () => void): () => void {
  musicOpenListeners.add(listener);
  return () => {
    musicOpenListeners.delete(listener);
  };
}

export function useMusicOpen(): boolean {
  return useSyncExternalStore(
    subscribeMusicOpen,
    () => musicOpen,
    () => false,
  );
}
