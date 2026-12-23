import { useSyncExternalStore } from 'react';
import type {
  GardenSnapshot,
  HealthInfo,
  MapManifest,
  ProjectInfo,
  SessionView,
} from '../../shared/types';
import type { GardenWorld } from '../game/world';

export interface ModInfo {
  id: string;
  name: string;
  version: string;
  description?: string;
}

export interface Settings {
  ambient: boolean;
}

export interface AppState {
  booted: boolean;
  fatal: string | null;
  health: HealthInfo | null;
  maps: MapManifest[];
  mods: ModInfo[];
  snapshot: GardenSnapshot | null;
  streamConnected: boolean;
  currentMapId: string | null;
  selectedId: string | null;
  hoverId: string | null;
  galleryOpen: boolean;
  rosterOpen: boolean;
  helpOpen: boolean;
  projectsOpen: boolean;
  onboardingOpen: boolean;
  onboardingDismissed: boolean;
  projects: ProjectInfo[];
  scopeRoots: string[];
  activeProjectId: string | null;
  projectBusy: boolean;
  demoBusy: boolean;
  notice: { text: string; nonce: number } | null;
  settings: Settings;
}

const LS_SETTINGS = 'agent-garden:settings';
const LS_ONBOARDING_SKIPPED = 'agent-garden:onboarding-skipped';
const mapKey = (projectId: string) => `agent-garden:map:${projectId}`;

function readOnboardingSkipped(): boolean {
  try {
    return localStorage.getItem(LS_ONBOARDING_SKIPPED) === '1';
  } catch {
    return false;
  }
}

let state: AppState = {
  booted: false,
  fatal: null,
  health: null,
  maps: [],
  mods: [],
  snapshot: null,
  streamConnected: false,
  currentMapId: null,
  selectedId: null,
  hoverId: null,
  galleryOpen: false,
  rosterOpen: false,
  helpOpen: false,
  projectsOpen: false,
  onboardingOpen: false,
  onboardingDismissed: false,
  projects: [],
  scopeRoots: [],
  activeProjectId: null,
  projectBusy: false,
  demoBusy: false,
  notice: null,
  settings: { ambient: true },
};

const listeners = new Set<() => void>();

export function getState(): AppState {
  return state;
}

export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const p = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...p };
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useApp<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state),
  );
}

export function useSelectedSession(): SessionView | null {
  const selectedId = useApp((s) => s.selectedId);
  const sessions = useApp((s) => s.snapshot?.sessions);
  if (!selectedId || !sessions) return null;
  return sessions.find((s) => s.id === selectedId) ?? null;
}

// ---------------------------------------------------------------------------
//  world bridge
// ---------------------------------------------------------------------------

let world: GardenWorld | null = null;
export function registerWorld(w: GardenWorld | null): void {
  world = w;
}
export function getWorld(): GardenWorld | null {
  return world;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return (await res.json()) as T;
}

let eventSource: EventSource | null = null;
let initialized = false;

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(LS_SETTINGS);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return { ambient: parsed.ambient !== false };
    }
  } catch {
    // private mode / disabled storage
  }
  return { ambient: true };
}

function saveSettings(s: Settings) {
  try {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(s));
  } catch {
    // ignore
  }
}

function pickMapFor(projectId: string, health: HealthInfo, maps: MapManifest[]): string | null {
  const ids = new Set(maps.map((m) => m.id));
  try {
    const stored = localStorage.getItem(mapKey(projectId));
    if (stored && ids.has(stored)) return stored;
  } catch {
    // ignore
  }
  if (health.defaultMap && ids.has(health.defaultMap)) return health.defaultMap;
  return maps[0]?.id ?? null;
}

function pickInitialMap(health: HealthInfo, maps: MapManifest[]): string | null {
  const ids = new Set(maps.map((m) => m.id));
  try {
    const fromUrl = new URLSearchParams(window.location.search).get('map');
    if (fromUrl && ids.has(fromUrl)) return fromUrl;
    const stored = localStorage.getItem(mapKey(health.project.id));
    if (stored && ids.has(stored)) return stored;
  } catch {
    // ignore
  }
  if (health.defaultMap && ids.has(health.defaultMap)) return health.defaultMap;
  return maps[0]?.id ?? null;
}

let adoptingFor: string | null = null;
let adoptSeq = 0;

/** A snapshot arrived for a different project (switched from the panel or another tab). */
async function adoptProject(snapshot: GardenSnapshot): Promise<void> {
  const pid = snapshot.project.id;
  if (adoptingFor === pid) return;
  adoptingFor = pid;
  const seq = ++adoptSeq;
  try {
    const [health, mapsRes, projectsRes] = await Promise.all([
      getJson<HealthInfo>('/api/health'),
      getJson<{ data: MapManifest[]; mods?: ModInfo[] }>('/api/maps'),
      getJson<{ activeId: string; projects: ProjectInfo[] }>('/api/projects'),
    ]);
    // A newer adoption started while we were fetching — drop these stale responses.
    if (seq !== adoptSeq) return;
    const maps = mapsRes.data ?? [];
    const currentMapId = pickMapFor(pid, health, maps);
    setState({
      health,
      maps,
      mods: mapsRes.mods ?? [],
      projects: projectsRes.projects ?? [],
      activeProjectId: pid,
      currentMapId,
      selectedId: null,
      hoverId: null,
    });
  } catch {
    // keep the old view; the next snapshot will retry
    if (seq === adoptSeq) adoptingFor = null;
  }
}

export function applySnapshot(snapshot: GardenSnapshot): void {
  setState((s) => {
    const selectedStillThere = !s.selectedId || snapshot.sessions.some((x) => x.id === s.selectedId);
    const hoverStillThere = !s.hoverId || snapshot.sessions.some((x) => x.id === s.hoverId);
    const projectChanged = s.activeProjectId !== null && snapshot.project.id !== s.activeProjectId;
    // selecting stale ids is fine for one tick during demo swaps — then it's cleared
    return {
      snapshot,
      selectedId: projectChanged || (s.selectedId && !selectedStillThere) ? null : s.selectedId,
      hoverId: projectChanged || (s.hoverId && !hoverStillThere) ? null : s.hoverId,
    };
  });
  if (state.activeProjectId !== snapshot.project.id) {
    void adoptProject(snapshot);
  }
}

function connectStream(): void {
  if (eventSource) return;
  try {
    eventSource = new EventSource('/api/stream');
    eventSource.addEventListener('snapshot', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as GardenSnapshot;
        applySnapshot(data);
      } catch {
        // ignore bad frame
      }
    });
    eventSource.onopen = () => setState({ streamConnected: true });
    eventSource.onerror = () => setState({ streamConnected: false });
  } catch {
    setState({ streamConnected: false });
  }
}

async function fetchScopeRoots(): Promise<string[]> {
  try {
    const res = await getJson<{ scopeRoots?: string[] }>('/api/settings');
    return Array.isArray(res.scopeRoots) ? res.scopeRoots : [];
  } catch {
    return state.scopeRoots;
  }
}

export async function initApp(): Promise<void> {
  if (initialized) return;
  initialized = true;
  const settings = loadSettings();
  setState({ settings });
  try {
    const [health, mapsRes, snapshot, projectsRes, scopeRoots] = await Promise.all([
      getJson<HealthInfo>('/api/health'),
      getJson<{ data: MapManifest[]; mods?: ModInfo[] }>('/api/maps'),
      getJson<GardenSnapshot>('/api/state'),
      getJson<{ activeId: string; projects: ProjectInfo[] }>('/api/projects'),
      fetchScopeRoots(),
    ]);
    const maps = mapsRes.data ?? [];
    const currentMapId = pickInitialMap(health, maps);
    const onboardingSkipped = readOnboardingSkipped();
    setState({
      booted: true,
      fatal: null,
      health,
      maps,
      mods: mapsRes.mods ?? [],
      snapshot,
      streamConnected: true,
      currentMapId,
      projects: projectsRes.projects ?? [],
      scopeRoots,
      onboardingDismissed: onboardingSkipped,
      onboardingOpen: scopeRoots.length === 0 && !onboardingSkipped,
      activeProjectId: snapshot.project.id,
      selectedId: null,
      hoverId: null,
    });
    connectStream();
    const params = new URLSearchParams(window.location.search);
    if (params.get('demo') === '1' && snapshot.mode !== 'demo') {
      void setDemo(true);
    }
  } catch (err) {
    setState({ booted: true, fatal: err instanceof Error ? err.message : String(err) });
  }
}

// ---------------------------------------------------------------------------
//  actions
// ---------------------------------------------------------------------------

export function setHover(id: string | null): void {
  if (state.hoverId !== id) setState({ hoverId: id });
}

export function selectSession(id: string | null): void {
  setState({ selectedId: id });
  world?.setSelected(id);
}

export function selectAndFocus(id: string): void {
  setState({ selectedId: id, rosterOpen: false, hoverId: null });
  world?.setSelected(id);
  world?.focusActor(id);
}

export function focusSelected(): void {
  if (state.selectedId) world?.focusActor(state.selectedId);
}

export function setCurrentMap(id: string): void {
  const exists = state.maps.some((m) => m.id === id);
  if (!exists) return;
  setState({ currentMapId: id, galleryOpen: false, selectedId: null, hoverId: null });
  world?.setSelected(null);
  try {
    const pid = state.snapshot?.project.id ?? state.health?.project.id;
    if (pid) localStorage.setItem(mapKey(pid), id);
    const url = new URL(window.location.href);
    url.searchParams.set('map', id);
    window.history.replaceState(null, '', url.toString());
  } catch {
    // ignore
  }
}

export async function setDemo(enabled: boolean): Promise<void> {
  if (state.demoBusy) return;
  const locked = state.health?.source.id === 'demo' && false;
  void locked;
  setState({ demoBusy: true });
  try {
    const res = await fetch('/api/demo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    if (enabled) {
      setState({ selectedId: null, hoverId: null, rosterOpen: false });
      world?.setSelected(null);
    }
    // pull immediately; SSE will keep it fresh afterwards
    const snapshot = await getJson<GardenSnapshot>('/api/state');
    applySnapshot(snapshot);
    showNotice(enabled ? 'Demo troupe is clocking in…' : 'Back to the real garden');
  } catch (err) {
    showNotice(`Could not switch mode: ${err instanceof Error ? err.message : 'error'}`);
  } finally {
    setState({ demoBusy: false });
  }
}

let noticeTimer = 0;
export function showNotice(text: string): void {
  const nonce = Date.now();
  setState({ notice: { text, nonce } });
  window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    if (state.notice?.nonce === nonce) setState({ notice: null });
  }, 2400);
}

export function dismissNotice(): void {
  setState({ notice: null });
}

export function toggleAmbient(): void {
  const settings = { ...state.settings, ambient: !state.settings.ambient };
  setState({ settings });
  saveSettings(settings);
  world?.setAmbient(settings.ambient);
}

export function setGalleryOpen(open: boolean): void {
  setState({ galleryOpen: open, rosterOpen: false, helpOpen: false, projectsOpen: false, hoverId: null });
}

export function setRosterOpen(open: boolean): void {
  setState({ rosterOpen: open, galleryOpen: false, helpOpen: false, projectsOpen: false });
}

export function setHelpOpen(open: boolean): void {
  setState({ helpOpen: open, galleryOpen: false, rosterOpen: false, projectsOpen: false });
}

export async function copyText(text: string, label: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showNotice(label);
  } catch {
    showNotice('Could not copy — select it manually');
  }
}

export function setProjectsOpen(open: boolean): void {
  setState({ projectsOpen: open, galleryOpen: false, rosterOpen: false, helpOpen: false, hoverId: null });
}

export function openOnboarding(): void {
  setState({ onboardingOpen: true, galleryOpen: false, rosterOpen: false, helpOpen: false, hoverId: null });
}

/** Skip first-run onboarding for good; the Project switcher still offers discovery setup. */
export function skipOnboarding(): void {
  try {
    localStorage.setItem(LS_ONBOARDING_SKIPPED, '1');
  } catch {
    // private mode / disabled storage
  }
  setState({ onboardingOpen: false, onboardingDismissed: true });
}

export function finishOnboarding(): void {
  setState({ onboardingOpen: false, onboardingDismissed: true });
}

async function adoptAfterSwitch(): Promise<void> {
  const [health, mapsRes, snapshot, projectsRes] = await Promise.all([
    getJson<HealthInfo>('/api/health'),
    getJson<{ data: MapManifest[]; mods?: ModInfo[] }>('/api/maps'),
    getJson<GardenSnapshot>('/api/state'),
    getJson<{ activeId: string; projects: ProjectInfo[] }>('/api/projects'),
  ]);
  const maps = mapsRes.data ?? [];
  const pid = snapshot.project.id;
  const currentMapId = pickMapFor(pid, health, maps);
  adoptingFor = pid;
  setState({
    health,
    maps,
    mods: mapsRes.mods ?? [],
    snapshot,
    projects: projectsRes.projects ?? [],
    activeProjectId: pid,
    currentMapId,
    selectedId: null,
    hoverId: null,
  });
  try {
    const url = new URL(window.location.href);
    if (currentMapId) url.searchParams.set('map', currentMapId);
    window.history.replaceState(null, '', url.toString());
  } catch {
    // ignore
  }
  world?.setSelected(null);
}

export async function switchProject(id: string): Promise<void> {
  if (state.projectBusy) return;
  if (id === state.activeProjectId) {
    setProjectsOpen(false);
    return;
  }
  setState({ projectBusy: true });
  try {
    const res = await fetch('/api/active-project', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = (await res.json()) as { error?: string; project?: ProjectInfo };
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    await adoptAfterSwitch();
    setState({ projectsOpen: false });
    showNotice(`Now watching ${data.project?.name ?? 'project'}`);
  } catch (err) {
    showNotice(`Could not switch project: ${err instanceof Error ? err.message : 'error'}`);
  } finally {
    setState({ projectBusy: false });
  }
}

export async function addProject(path: string): Promise<boolean> {
  const trimmed = path.trim();
  if (!trimmed || state.projectBusy) return false;
  setState({ projectBusy: true });
  try {
    const res = await fetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: trimmed, activate: true }),
    });
    const data = (await res.json()) as { error?: string; project?: ProjectInfo };
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    await adoptAfterSwitch();
    setState({ projectsOpen: false });
    showNotice(`Added and watching ${data.project?.name ?? 'project'}`);
    return true;
  } catch (err) {
    showNotice(`Could not add project: ${err instanceof Error ? err.message : 'error'}`);
    return false;
  } finally {
    setState({ projectBusy: false });
  }
}

export interface ScopeSaveResult {
  ok: boolean;
  error?: string;
}

export async function setScopeRoots(roots: string[]): Promise<ScopeSaveResult> {
  if (state.projectBusy) return { ok: false, error: 'Still busy with another project update — try again in a moment.' };
  setState({ projectBusy: true });
  try {
    const res = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scopeRoots: roots }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string; scopeRoots?: string[] };
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const saved = data.scopeRoots ?? [];
    setState({ scopeRoots: saved });
    await refreshProjects();
    showNotice(saved.length === 0 ? 'Discovery folders cleared' : 'Discovery folders saved');
    return { ok: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : 'Something went wrong';
    showNotice(`Could not save discovery folders: ${error}`);
    return { ok: false, error };
  } finally {
    setState({ projectBusy: false });
  }
}

export interface FolderListing {
  path: string;
  parent: string | null;
  dirs: { name: string; path: string }[];
}

export async function browseFolders(path: string): Promise<{ ok: true; listing: FolderListing } | { ok: false; error: string }> {
  try {
    const res = await fetch(`/api/fs/dirs?path=${encodeURIComponent(path)}`);
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      path?: string;
      parent?: string | null;
      dirs?: { name: string; path: string }[];
    };
    if (!res.ok || typeof data.path !== 'string') {
      return { ok: false, error: data.error ?? `Could not list that folder (HTTP ${res.status}).` };
    }
    return {
      ok: true,
      listing: { path: data.path, parent: data.parent ?? null, dirs: Array.isArray(data.dirs) ? data.dirs : [] },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not list that folder.' };
  }
}

export async function refreshProjects(): Promise<void> {
  try {
    const [projectsRes, scopeRoots] = await Promise.all([
      getJson<{ activeId: string; projects: ProjectInfo[] }>('/api/projects'),
      fetchScopeRoots(),
    ]);
    setState({ projects: projectsRes.projects ?? [], scopeRoots });
  } catch {
    // ignore
  }
}

export function retryBoot(): void {
  window.location.reload();
}
