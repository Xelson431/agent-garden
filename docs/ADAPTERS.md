# Adapters — teaching Agent Garden about a new CLI

Agent Garden watches coding agents. It does not care *where* they come from: an **adapter** translates one source into the normalized session shape the rest of the app understands. Three live adapters ship — **OpenCode**, **Claude Code** and **Codex** — and their sessions are merged into one garden (each tagged with its `harness`). Another CLI can be added without touching the reducer, the maps or the UI.

## The contract

From `src/adapters/types.ts`:

```ts
export interface AdapterContext {
  /** Absolute, realpath-resolved root of the project this garden watches. */
  projectRoot: string;
  projectName: string;
  timeoutMs?: number;
}

export interface AdapterDetection {
  available: boolean;
  version?: string | null;
  note?: string | null;
}

export interface ProjectCandidate {
  root: string;                  // absolute project folder this harness has worked in
  harness: string;               // adapter id
  lastActive?: number;           // ms epoch, optional sort hint
}

export interface AgentSourceAdapter {
  id: string;                    // "opencode", "claude-code", "codex", …
  label: string;                 // shown in the UI
  kind: 'live' | 'demo';
  detect(ctx: AdapterContext): Promise<AdapterDetection>;
  snapshot(ctx: AdapterContext): Promise<SourceSnapshot>;
  listProjects?(): Promise<ProjectCandidate[]>;  // feeds the project switcher
}
```

`snapshot()` returns:

```ts
interface SourceSnapshot {
  sourceId: string;              // matches adapter.id
  label: string;
  connected: boolean;            // false = source absent; UI shows the note
  version?: string | null;
  note?: string | null;          // human hint shown in the offline/empty state
  sessions: RawAgentSession[];
  capturedAt: number;
}
```

### `RawAgentSession` — the only shape the app consumes

```ts
interface RawAgentSession {
  id: string;
  parentId: string | null;       // set for subagents / child sessions
  title: string;                 // job title shown in bubbles/cards/events
  agent: string;                 // raw agent name; mapped to a garden role later
  harness?: string;              // 'opencode' | 'claude-code' | 'codex' | … → badge
  active: boolean;               // is it running right now?
  waiting?: boolean;             // blocked on user approval → "!" bubble
  currentTool?: string | null;   // tool name; drives the bubble icon
  toolStatus?: 'running' | 'streaming' | 'completed' | 'error' | null;
  toolHint?: string | null;      // short hint (path, command); keep it < 60 chars
  model?: string | null;
  tokens?: number;
  cost?: number | null;
  createdAt: number;
  updatedAt: number;             // sessions idle > 20 min are hidden automatically
  outcome?: 'succeeded' | 'failed' | 'interrupted' | null;
  directory?: string | null;     // only sessions under ctx.projectRoot should be returned
}
```

That's the whole job: **return only sessions belonging to `ctx.projectRoot`, set `harness`, `active`/`waiting` accurately, and report the current tool while active.** Use `isWithinRoot(dir, ctx.projectRoot)` from `src/adapters/fsutil.ts` for the directory check: it resolves symlinks and matches the root itself or any nested subfolder, so selecting a parent folder aggregates sessions from nested projects across every harness. The reducer derives `working` / `thinking` / `waiting` / `done` / `failed` / `resting`, the chronicle, counts, harness label and role mapping from this.

`listProjects()` results are advisory: `ProjectHub.listProjects()` keeps only candidates inside the discovery folders configured via `GET/POST /api/settings` (`scopeRoots` in `~/.config/agent-garden/settings.json`), while the watched root, manual projects and config `projects` are always listed.

## Checklist for a new adapter

1. Create `src/adapters/<name>.ts` exporting an `AgentSourceAdapter`.
2. **Discover** the CLI's live state. Prefer a local HTTP/IPC API; otherwise read its session store read-only. Support env overrides for URL/credentials so remote/dev setups work.
3. **Scope to the project.** Compare the session's working directory against `ctx.projectRoot` with `isWithinRoot` (resolve symlinks; include subdirectories, so parent-folder selection aggregates nested projects). Include child sessions whose ancestor belongs to the project. Never return sessions from other projects.
4. **Map activity.** `active` should be true while the agent is running (including when it's waiting for a tool permission). Set `waiting: true` when the CLI is blocked on user approval if the source exposes it.
5. **Map the current tool** for active sessions: name, status (`running` | `streaming` | `error` | `completed`) and a short hint (e.g. a file path or command). If you can only see that the agent is "busy", leave `currentTool` null — the gardener will show the thinking "…" bubble.
6. **Be resilient.** Every network/fs call needs a timeout. On any failure return `connected: false` with a helpful `note` instead of throwing. Never throw out of `snapshot()` if you can avoid it — the engine catches, but a specific note is nicer.
7. **Be read-only.** Adapters must not create, modify or cancel sessions unless a future feature explicitly asks for write-back.
8. Register the adapter in `src/adapters/index.ts` (`liveAdapters`). Live adapters are polled in parallel and merged by the engine — implement `listProjects()` if your harness can tell which projects it has worked in (that feeds the project switcher).
9. Add a fixture-based test for your parsing/mapping helpers. (See `tests/reduce.test.ts` for how normalized snapshots are tested.)
10. Pick a badge id/color: add an entry to `HARNESSES` in `src/shared/harness.ts` and the badge loop in `src/web/game/sprites.ts` (`buildHelpers`).

## Reference: the OpenCode adapter

`src/adapters/opencode.ts` targets **OpenCode 2.6.x** and makes only GET requests:

- **Service discovery** — `~/.local/state/opencode/service.json` contains `{ url, password, pid, version }`. Auth is HTTP Basic with username `opencode` and the password as the password. Override with `AGENT_GARDEN_OPENCODE_URL` + `AGENT_GARDEN_OPENCODE_PASSWORD`.
- **Sessions** — `GET /api/session?limit=80&order=desc` returns `{ data: [...] }` with `id`, `parentID`, `agent`, `title`, `model`, `cost`, `tokens`, `outcome`, `time.{created,updated}`, `location.directory`.
- **Active set** — `GET /api/session/active` returns `{ data: { [sessionID]: { type: 'running' } } }`.
- **Project scoping** — `isWithinRoot(location.directory, ctx.projectRoot)` (symlink-normalized, nested subfolders included); plus descendants of those sessions even if their own directory field differs.
- **Current tool** — for active sessions it fetches `GET /api/session/{id}/message?limit=8` and inspects the last assistant message's `content[]`. A `type: 'tool'` block with `state.status` `running`/`streaming` becomes `currentTool` + `toolHint` (first of `command`, `filePath`, `path`, `pattern`, `query`, `url`, `description`, `prompt`, `target`). If the latest tool is already finished, the session is "thinking" until the next tool starts.
- **Permissions** — `GET /api/permission/request` is parsed defensively for `sessionID`-like fields; any pending request marks that session `waiting`.

The upstream v2 HTTP API is marked experimental. If OpenCode changes an endpoint, this one file changes. If backwards compatibility across OpenCode versions becomes painful, the planned fallback is a **thin plugin adapter**: an optional OpenCode plugin that subscribes to its own event hooks (`session.*`, `tool.execute.*`, `permission.asked`, …) and posts `RawAgentSession` updates to the bridge on a local port. The bridge would merge snapshots from both adapters — the contract above stays the same.

## Reference: the Claude Code adapter

`src/adapters/claude-code.ts` reads the JSONL transcripts Claude Code writes to `~/.claude/projects/<encoded-cwd>/`:

- **Sessions** — `*.jsonl` files whose first lines carry the session `cwd`; scoped to `ctx.projectRoot` with `isWithinRoot` (realpath + nested subdirectories), only files touched in the last 20 minutes.
- **Subagents** — `<sessionId>/subagents/agent-*.meta.json` gives agent type/name and parent; matching `agent-*.jsonl` transcripts become child sessions (`claude:<sessionId>:<agentId>`).
- **State** — reading the head (for title/model/cwd) and tail (last assistant tool_use, user permission prompts) with bounded bytes and timeouts. Recent file activity → `active`; a pending permission-style prompt → `waiting`; tool_use-derived status drives working/thinking.
- **Tool hints** — short snippet from the tool input (file path, command, pattern), clamped.
- **Projects** — `listProjects()` scans the project directories and returns each with its latest mtime.

## Reference: the Codex adapter

`src/adapters/codex.ts` reads `~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl`:

- **Sessions** — the first `session_meta` line provides session id and `cwd`; scoped to `ctx.projectRoot` with `isWithinRoot` (nested subfolders included), only recent files (`mtime` within 20 min).
- **State** — `event_msg` `task_started` / `task_complete` drive turn activity; custom/tool calls marked in-progress become `currentTool`; user messages become the title; `token_count` events supply tokens.
- **Projects** — `listProjects()` returns folders seen in recent rollouts.

## Demo adapter

`src/adapters/demo.ts` simulates eleven agents across all three harnesses (OpenCode root keeper + workers, a Claude Code cast, and a solo Codex root) with working/waiting/resting phases on a timeline. It exists so:

- every map can be previewed before connecting a real CLI,
- the UI can be developed and tested offline,
- screenshots and docs are reproducible.

It produces the exact same `SourceSnapshot`, so it exercises the real reducer, role mapping, station routing and animation paths. The bridge's `POST /api/demo` toggles between the live adapter and this one at runtime; `demo.reset()` restarts the show whenever demo is switched on.

## Roadmap adapters

- **Custom sources** — a tiny HTTP adapter that accepts `RawAgentSession[]` from anything.
- **Gemini CLI / Aider / Cursor** — same pattern: read local logs read-only and map to `RawAgentSession`.

If you build one, open a PR with a fixture and a short note in this file. Keep tool hints short and privacy-conscious: they are shown in the UI and sent only over localhost.
