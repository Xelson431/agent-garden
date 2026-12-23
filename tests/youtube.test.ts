import { describe, expect, it } from 'vitest';
import {
  DEFAULT_VOLUME,
  embedFor,
  normalizeStoredMusic,
  parseMusicInput,
  playerConfigFor,
  playerErrorText,
  providerLabel,
  sourceDisplayLabel,
  youtubeOEmbedUrl,
} from '../src/web/lib/youtube';

const PL = 'PL1234567890abcdef';
const VID = 'dQw4w9WgXcQ';
const SPOTIFY_PL = '37i9dQZF1DXcBWIGoYBM5M';
const SPOTIFY_TRACK = '4cOdK2wGLETKBW3PvgPWqT';
const APPLE_PL_PATH = 'us/playlist/todays-hits/pl.f4d106fed2bd41149aaacabb233eb5eb';

describe('parseMusicInput — YouTube', () => {
  it('parses playlist URLs from youtube.com, music.youtube.com and watch links', () => {
    for (const raw of [
      `https://www.youtube.com/playlist?list=${PL}`,
      `https://youtube.com/playlist?list=${PL}&si=share`,
      `https://music.youtube.com/playlist?list=${PL}`,
      `https://www.youtube.com/watch?v=${VID}&list=${PL}&index=4`,
      `music.youtube.com/watch?v=${VID}&list=${PL}`,
      `youtu.be/${VID}?list=${PL}`,
      `https://m.youtube.com/playlist?list=${PL}`,
    ]) {
      expect(parseMusicInput(raw)).toEqual({
        provider: 'youtube',
        kind: 'playlist',
        id: PL,
        url: `https://music.youtube.com/playlist?list=${PL}`,
      });
    }
  });

  it('parses raw playlist IDs', () => {
    expect(parseMusicInput(`  ${PL} `)?.kind).toBe('playlist');
    expect(parseMusicInput('RDCLAK5uy_kExampleMixId123')?.kind).toBe('playlist');
    expect(parseMusicInput('OLAK5uy_kExampleAlbumId12')?.kind).toBe('playlist');
    expect(parseMusicInput(`RD${PL}`)?.kind).toBe('playlist');
  });

  it('parses single videos from watch, shorts, embed, live, youtu.be and raw IDs', () => {
    for (const raw of [
      `https://www.youtube.com/watch?v=${VID}`,
      `https://music.youtube.com/watch?v=${VID}`,
      `https://youtu.be/${VID}?t=42`,
      `https://www.youtube.com/shorts/${VID}`,
      `https://www.youtube.com/embed/${VID}`,
      `https://www.youtube.com/live/${VID}`,
      `www.youtube.com/watch?v=${VID}`,
      VID,
      `  ${VID}  `,
    ]) {
      expect(parseMusicInput(raw)).toEqual({
        provider: 'youtube',
        kind: 'video',
        id: VID,
        url: `https://www.youtube.com/watch?v=${VID}`,
      });
    }
  });

  it('rejects junk, non-music hosts, spoofed hosts and malformed IDs', () => {
    for (const raw of [
      '',
      '   ',
      'hello world',
      'https://vimeo.com/123456',
      `https://evil.com/watch?v=${VID}`,
      `https://youtube.com.evil.com/watch?v=${VID}`,
      `https://notyoutube.com/playlist?list=${PL}`,
      `https://youtube.com@evil.com/watch?v=${VID}`,
      `ftp://youtube.com/watch?v=${VID}`,
      'javascript:alert(1)',
      'https://www.youtube.com/watch?v=tooShort',
      'https://www.youtube.com/playlist?list=abc',
      'https://www.youtube.com/',
      'https://www.youtube.com/watch',
      'short',
      `https://music.apple.com.evil.com/us/song/x/123456`,
    ]) {
      expect(parseMusicInput(raw), raw).toBeNull();
    }
  });

  it('prefers the playlist when both v and list are present', () => {
    expect(parseMusicInput(`https://www.youtube.com/watch?v=${VID}&list=${PL}`)?.kind).toBe('playlist');
    // Invalid list falls back to the video when one is present.
    expect(parseMusicInput(`https://www.youtube.com/watch?v=${VID}&list=bad`)?.kind).toBe('video');
  });
});

describe('parseMusicInput — Spotify', () => {
  it('parses playlist, track, album and artist links, intl paths, embed links and URIs', () => {
    const pl = parseMusicInput(`https://open.spotify.com/playlist/${SPOTIFY_PL}?si=abc123`);
    expect(pl).toEqual({
      provider: 'spotify',
      kind: 'playlist',
      id: `https://open.spotify.com/playlist/${SPOTIFY_PL}`,
      url: `https://open.spotify.com/playlist/${SPOTIFY_PL}`,
      embedUrl: `https://open.spotify.com/embed/playlist/${SPOTIFY_PL}?utm_source=generator`,
    });
    for (const raw of [
      `https://open.spotify.com/intl-fr/track/${SPOTIFY_TRACK}`,
      `https://open.spotify.com/embed/track/${SPOTIFY_TRACK}`,
      `spotify:track:${SPOTIFY_TRACK}`,
      `spotify:track:${SPOTIFY_TRACK}?si=xyz`,
      `open.spotify.com/track/${SPOTIFY_TRACK}`,
    ]) {
      expect(parseMusicInput(raw), raw).toMatchObject({
        provider: 'spotify',
        kind: 'track',
        id: `https://open.spotify.com/track/${SPOTIFY_TRACK}`,
        embedUrl: `https://open.spotify.com/embed/track/${SPOTIFY_TRACK}?utm_source=generator`,
      });
    }
    expect(parseMusicInput(`spotify:playlist:${SPOTIFY_PL}`)?.kind).toBe('playlist');
    expect(parseMusicInput(`https://open.spotify.com/album/${SPOTIFY_PL}`)?.kind).toBe('album');
    expect(parseMusicInput(`https://open.spotify.com/artist/${SPOTIFY_PL}`)?.kind).toBe('artist');
  });

  it('rejects malformed Spotify IDs, foreign hosts and unsupported kinds', () => {
    for (const raw of [
      'https://open.spotify.com/playlist/short',
      'https://open.spotify.com/show/1234567890123456789012',
      'https://open.spotify.com/playlist/../../../etc',
      `https://open.spotify.com.evil.com/playlist/${SPOTIFY_PL}`,
      'https://spotify.link/abc123',
      'spotify:playlist:bad',
    ]) {
      expect(parseMusicInput(raw), raw).toBeNull();
    }
  });
});

describe('parseMusicInput — Apple Music', () => {
  it('parses playlist, album and song links and canonicalizes the country + embed host', () => {
    expect(parseMusicInput(`https://music.apple.com/${APPLE_PL_PATH}?l=en-GB`)).toEqual({
      provider: 'apple',
      kind: 'playlist',
      id: `https://music.apple.com/${APPLE_PL_PATH}`,
      url: `https://music.apple.com/${APPLE_PL_PATH}`,
      embedUrl: `https://embed.music.apple.com/${APPLE_PL_PATH}`,
    });
    expect(parseMusicInput('https://music.apple.com/us/album/random-access-memories/617154241?i=617154366')).toEqual({
      provider: 'apple',
      kind: 'album',
      id: 'https://music.apple.com/us/album/random-access-memories/617154241?i=617154366',
      url: 'https://music.apple.com/us/album/random-access-memories/617154241?i=617154366',
      embedUrl: 'https://embed.music.apple.com/us/album/random-access-memories/617154241?i=617154366',
    });
    // Missing storefront defaults to us; song links ignore arbitrary query junk.
    expect(parseMusicInput('https://music.apple.com/song/get-lucky/617154366?l=fr')).toEqual({
      provider: 'apple',
      kind: 'song',
      id: 'https://music.apple.com/us/song/get-lucky/617154366',
      url: 'https://music.apple.com/us/song/get-lucky/617154366',
      embedUrl: 'https://embed.music.apple.com/us/song/get-lucky/617154366',
    });
  });

  it('rejects bad hosts, kinds, IDs and malformed paths', () => {
    for (const raw of [
      'https://music.apple.com/us/artist/foo/617154241',
      `https://music.apple.com/us/playlist/name/bad`,
      `https://music.apple.com/us/album/name/short`,
      `https://music.apple.com/us/album/name/123456/extra`,
      `https://music.apple.com.evil.com/${APPLE_PL_PATH}`,
      'https://music.apple.com/us/playlist/name/pl.x?i=../../',
    ]) {
      expect(parseMusicInput(raw), raw).toBeNull();
    }
  });
});

describe('parseMusicInput — SoundCloud and Deezer', () => {
  it('parses SoundCloud tracks, sets and private share links', () => {
    const track = parseMusicInput('https://soundcloud.com/artist-name/some-track?utm_source=clipboard');
    expect(track).toMatchObject({
      provider: 'soundcloud',
      kind: 'track',
      id: 'https://soundcloud.com/artist-name/some-track',
      url: 'https://soundcloud.com/artist-name/some-track',
    });
    expect(track?.embedUrl).toContain(
      `https://w.soundcloud.com/player/?url=${encodeURIComponent('https://soundcloud.com/artist-name/some-track')}`,
    );
    expect(parseMusicInput('https://m.soundcloud.com/artist-name/sets/chill-mix')).toMatchObject({
      provider: 'soundcloud',
      kind: 'playlist',
      url: 'https://soundcloud.com/artist-name/sets/chill-mix',
    });
    expect(parseMusicInput('https://soundcloud.com/artist-name/some-track/s-AbC123')).toMatchObject({
      provider: 'soundcloud',
      kind: 'track',
    });
  });

  it('rejects SoundCloud profiles, reserved paths and bad slugs', () => {
    for (const raw of [
      'https://soundcloud.com/artist-name',
      'https://soundcloud.com/discover',
      'https://soundcloud.com/artist-name/sets',
      'https://soundcloud.com/artist-name/track/extra',
      'https://soundcloud.com/artist-name/track/not-private',
      'https://soundcloud.com.evil.com/artist/track',
    ]) {
      expect(parseMusicInput(raw), raw).toBeNull();
    }
  });

  it('parses Deezer tracks, albums and playlists with optional locale', () => {
    expect(parseMusicInput('https://www.deezer.com/us/playlist/908622995?utm=1')).toEqual({
      provider: 'deezer',
      kind: 'playlist',
      id: 'https://www.deezer.com/playlist/908622995',
      url: 'https://www.deezer.com/playlist/908622995',
      embedUrl: 'https://widget.deezer.com/widget/dark/playlist/908622995',
    });
    expect(parseMusicInput('https://deezer.com/album/302127')?.embedUrl).toBe(
      'https://widget.deezer.com/widget/dark/album/302127',
    );
    expect(parseMusicInput('https://www.deezer.com/fr/track/3135556')).toMatchObject({
      provider: 'deezer',
      kind: 'track',
      embedUrl: 'https://widget.deezer.com/widget/dark/track/3135556',
    });
  });

  it('rejects bad Deezer kinds, IDs and hosts', () => {
    for (const raw of [
      'https://www.deezer.com/artist/12345',
      'https://www.deezer.com/track/12',
      'https://www.deezer.com/track/abc',
      'https://deezer.com.evil.com/track/3135556',
    ]) {
      expect(parseMusicInput(raw), raw).toBeNull();
    }
  });
});

describe('parseMusicInput — direct audio files', () => {
  it('accepts http(s) audio file links with queries and strips hashes', () => {
    expect(parseMusicInput('https://cdn.example.com/music/calm.mp3?token=abc#t=10')).toEqual({
      provider: 'audio',
      kind: 'audio',
      id: 'https://cdn.example.com/music/calm.mp3?token=abc',
      url: 'https://cdn.example.com/music/calm.mp3?token=abc',
    });
    expect(parseMusicInput('http://192.168.1.10:8080/rain.ogg')?.provider).toBe('audio');
    expect(parseMusicInput('https://files.example.com/loop.flac')?.provider).toBe('audio');
  });

  it('rejects pages, non-audio extensions and unsafe schemes', () => {
    for (const raw of [
      'https://example.com/page.html',
      'https://example.com/song',
      'https://example.com/song.mp3.exe',
      'file:///tmp/song.mp3',
      'javascript:alert(1)//.mp3',
    ]) {
      expect(parseMusicInput(raw), raw).toBeNull();
    }
  });
});

describe('labels, embeds and YouTube helpers', () => {
  it('maps provider labels and display labels', () => {
    expect(providerLabel('youtube')).toBe('YouTube');
    expect(providerLabel('spotify')).toBe('Spotify');
    expect(providerLabel('apple')).toBe('Apple Music');
    expect(providerLabel('soundcloud')).toBe('SoundCloud');
    expect(providerLabel('deezer')).toBe('Deezer');
    expect(providerLabel('audio')).toBe('Audio');
    expect(sourceDisplayLabel(parseMusicInput(`https://open.spotify.com/playlist/${SPOTIFY_PL}`)!)).toBe(
      'Spotify playlist',
    );
    expect(sourceDisplayLabel(parseMusicInput('https://music.apple.com/us/song/x/617154366')!)).toBe(
      'Apple Music song',
    );
    expect(sourceDisplayLabel(parseMusicInput('https://soundcloud.com/u/sets/my-set')!)).toBe(
      'SoundCloud playlist',
    );
    expect(sourceDisplayLabel(parseMusicInput('https://cdn.example.com/a%20calm%20song.mp3')!)).toBe(
      'a calm song.mp3',
    );
  });

  it('returns official embed src + height per provider, null for YouTube/audio', () => {
    const spotify = embedFor(parseMusicInput(`https://open.spotify.com/playlist/${SPOTIFY_PL}`)!)!;
    expect(spotify).toMatchObject({
      src: `https://open.spotify.com/embed/playlist/${SPOTIFY_PL}?utm_source=generator`,
      height: 432,
      label: 'Spotify',
    });
    expect(spotify.allow).toContain('autoplay');
    expect(embedFor(parseMusicInput(`https://open.spotify.com/track/${SPOTIFY_TRACK}`)!)?.height).toBe(152);
    expect(embedFor(parseMusicInput(`https://music.apple.com/${APPLE_PL_PATH}`)!)?.height).toBe(450);
    expect(embedFor(parseMusicInput('https://music.apple.com/us/song/x/617154366')!)?.height).toBe(175);
    expect(embedFor(parseMusicInput('https://soundcloud.com/u/sets/s')!)?.height).toBe(320);
    expect(embedFor(parseMusicInput('https://soundcloud.com/u/t')!)?.height).toBe(166);
    expect(embedFor(parseMusicInput('https://www.deezer.com/track/3135556')!)?.height).toBe(120);
    expect(embedFor(parseMusicInput(`https://www.youtube.com/watch?v=${VID}`)!)).toBeNull();
    expect(embedFor(parseMusicInput('https://cdn.example.com/a.mp3')!)).toBeNull();
  });

  it('builds the public YouTube oEmbed URL for playlist titles', () => {
    const url = youtubeOEmbedUrl(VID);
    expect(url).toBe(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${VID}`)}&format=json`,
    );
  });

  it('loops YouTube playlists via listType/list and single videos via loop+playlist', () => {
    const pl = playerConfigFor(
      { provider: 'youtube', kind: 'playlist', id: PL, url: '' },
      'http://localhost:5173',
    );
    expect(pl.videoId).toBeUndefined();
    expect(pl.playerVars).toMatchObject({
      listType: 'playlist',
      list: PL,
      loop: 1,
      origin: 'http://localhost:5173',
      controls: 0,
      playsinline: 1,
    });

    const vid = playerConfigFor(
      { provider: 'youtube', kind: 'video', id: VID, url: '' },
      'http://localhost:5173',
    );
    expect(vid.videoId).toBe(VID);
    expect(vid.playerVars).toMatchObject({ loop: 1, playlist: VID });
    expect(vid.playerVars.list).toBeUndefined();
    expect(vid.playerVars.listType).toBeUndefined();
  });

  it('maps YouTube error codes to friendly text', () => {
    for (const code of [2, 5, 100, 101, 150, 999]) {
      expect(playerErrorText(code).length).toBeGreaterThan(10);
    }
  });
});

describe('normalizeStoredMusic', () => {
  it('accepts legacy entries (no provider) and clamps volume', () => {
    expect(normalizeStoredMusic({ source: { kind: 'video', id: VID }, volume: 150 })).toEqual({
      source: { provider: 'youtube', kind: 'video', id: VID, url: `https://www.youtube.com/watch?v=${VID}` },
      volume: 100,
    });
    expect(normalizeStoredMusic({ source: { kind: 'playlist', id: PL }, volume: -4 })?.volume).toBe(0);
    expect(normalizeStoredMusic({ source: { kind: 'playlist', id: PL }, volume: 'loud' })?.volume).toBe(
      DEFAULT_VOLUME,
    );
  });

  it('round-trips new multi-provider entries by re-parsing their canonical URL', () => {
    const spotify = parseMusicInput(`https://open.spotify.com/playlist/${SPOTIFY_PL}`)!;
    expect(
      normalizeStoredMusic({
        source: { provider: 'spotify', kind: 'playlist', id: spotify.url },
        volume: 40,
      }),
    ).toEqual({ source: spotify, volume: 40 });

    const apple = parseMusicInput('https://music.apple.com/us/album/x/617154241?i=617154366')!;
    expect(
      normalizeStoredMusic({ source: { provider: 'apple', kind: 'album', id: apple.url }, volume: 55 }),
    ).toEqual({ source: apple, volume: 55 });

    const audio = parseMusicInput('https://cdn.example.com/song.mp3')!;
    expect(
      normalizeStoredMusic({ source: { provider: 'audio', kind: 'audio', id: audio.url }, volume: 30 })?.source,
    ).toEqual(audio);
  });

  it('drops malformed or tampered state and rejects provider/kind mismatches', () => {
    expect(normalizeStoredMusic(null)).toBeNull();
    expect(normalizeStoredMusic('nope')).toBeNull();
    expect(normalizeStoredMusic({ volume: 50 })).toBeNull();
    expect(normalizeStoredMusic({ source: { kind: 'playlist', id: '../../etc/passwd' }, volume: 40 })).toBeNull();
    expect(normalizeStoredMusic({ source: { kind: 'video', id: 'short' }, volume: 40 })).toBeNull();
    expect(normalizeStoredMusic({ source: { kind: 'other', id: PL }, volume: 40 })).toBeNull();
    // Legacy YouTube entries ignore a stored URL (re-derived from id).
    const clean = normalizeStoredMusic({
      source: { kind: 'playlist', id: PL, url: 'javascript:alert(1)' },
      volume: 55,
    });
    expect(clean?.source.url).toBe(`https://music.youtube.com/playlist?list=${PL}`);
    expect(clean?.source.provider).toBe('youtube');

    // Multi-provider entries must re-parse to the same provider + kind.
    expect(
      normalizeStoredMusic({
        source: { provider: 'spotify', kind: 'playlist', id: 'https://evil.com/playlist/x' },
        volume: 40,
      }),
    ).toBeNull();
    expect(
      normalizeStoredMusic({
        source: { provider: 'spotify', kind: 'track', id: `https://open.spotify.com/playlist/${SPOTIFY_PL}` },
        volume: 40,
      }),
    ).toBeNull();
    expect(
      normalizeStoredMusic({ source: { provider: 'unknown', kind: 'playlist', id: PL }, volume: 40 }),
    ).toBeNull();
  });
});
