# Architecture & Project Registry Design

This document describes the core architectural decisions behind **Session Atlas** (`session-atlas`), including how Paseo storage boundaries shape the project registry, how session-to-project resolution works, and how workspace policies, Codex integration, and mobile loading performance are designed.

---

## 1. Storage Boundaries in Paseo

Session Atlas organizes its state across three scopes based on what Paseo provides natively:

| Scope | Stored In | Contents | Why |
| --- | --- | --- | --- |
| **Host settings** | `~/.paseo/plugin-settings/session-atlas/` (`organization`, `registry`, `archive-guard`, `workspace-policy`, `import-paths`) | Pins, hidden state, sort order, project renames/aliases/roots/non-project marks, manual session moves, guard & policy configs | Shared automatically across desktop, web, and mobile clients connected to the same host. Paseo's project layer only stores names (no custom metadata), so the plugin owns the project registry. |
| **Workspace metadata** | Paseo workspace metadata (`session-atlas`, `session-atlas-duplicate`; backward-compatible reads for legacy `codex-sidebar`) | Lightweight markers indicating a project's default workspace or a detected duplicate plain workspace | Avoids coupling default-workspace lookup to mutable display titles. |
| **Device settings** | Client-side Paseo settings (`codex-sessions`, `session-cache`) | Folded/expanded state, appearance customization, instant-open session list cache | Layout density and collapsed rows are device-specific (e.g., phone vs. desktop). |

> **Design constraint**: Paseo's `workspaceId` on an existing agent is read-only, and writing labels back to archived agents is not reliable. Therefore, historical sessions are never migrated across workspaces; project membership is derived deterministically at read time via the resolution pipeline below.

---

## 2. Session-to-Project Resolution Pipeline

Every session's project group is resolved in strict priority order:

1. **Manual move (`registry.moves`)**: Explicit user override via the session `⋯` menu. Always wins.
2. **Import / provider labels**: `codexGroup` or `codexProject` labels attached at import time.
3. **Workspace's Paseo project**: Resolves through the session's workspace (worktrees inherit their source project), covering sessions created from Paseo's native `+` button.
4. **Registered project roots**: Longest path-prefix match against user-added roots and read-only roots discovered from Codex's `.codex-global-state.json`.
5. **Scratch directory**: Sessions running under the configured scratch directory (default `~/Documents/Agents/scratch`) map to the system `(No project)` group.
6. **Fallback**: Sessions without any match fall back to the system `Other` group.

### Name Normalization & Registry Rules
- Project names and aliases are normalized by lowercasing and stripping `-` and `_` (so `my-app` and `MY_APP` resolve to the same project).
- User corrections (`renames`, `aliases`, `notProject`, `roots`, `moves`) are stored as rules layered on top of automatic resolution rather than mutating source data, so every rule can be inspected and undone in one place via the **Organization rules** dialog.
- Internal sentinel keys for system groups (`NO_PROJECT` and `OTHER`) are kept stable in persisted settings, while the UI translates them via `displayGroup()` according to the active Paseo language.

---

## 3. Default Workspace & Duplicate Protection

To avoid creating fragmented plain workspaces for the same project directory, Session Atlas uses a three-layer strategy (worktrees are never restricted):

1. **Guidance**: Clicking `+` on a project row always targets that project's default plain workspace (preferring one marked with `session-atlas.default`, then one matching the project name, then the busiest plain workspace; creating one only if none exists). Clicking `+` on `(No project)` uses the configurable scratch directory (auto-created if missing).
2. **Detection & notification (`workspace.create.after`)**: If a duplicate plain workspace is created for a directory that already has one, the new workspace is tagged with `session-atlas-duplicate` metadata and a notification links directly to the original workspace.
3. **Optional blocking (`workspace.create.before`, off by default)**: When explicitly enabled in **New Workspace** settings, rejects duplicate plain workspace creation for directories that already have one.

---

## 4. Cross-Agent Rename Sync & Codex Integration

- **Rename sync**: Renaming a session updates Paseo via `paseo agent update --name` first, then dispatches to a provider adapter:
  - **Codex**: `thread/name/set` via `codex app-server`.
  - **Claude Code**: Appends a standard title record to the session JSONL file.
  - **OpenCode**: Invokes the `opencode` CLI.
  - Unsupported providers retain the Paseo rename and return a non-fatal note.
- **Read-only Codex import**: Reads Codex's highest-numbered `state_*.sqlite` and `.codex-global-state.json` strictly read-only. Required SQLite columns are validated before querying so upstream Codex schema changes fail safely with a clear message.
- **Import undo & Archive Guard**: Undoing an import archives the imported Paseo agents (never deletes data) and restores any Codex threads archived as a side effect. Archive Guard (off by default) listens to `agent.archive.after` and schedules batched restoration passes (`~0.5s`, `3s`, `8s`) via `codex app-server`.

---

## 5. Mobile & High-Latency Loading Performance

On mobile clients connected over high-latency links, round-trip latency dominates perceived load time rather than payload size:

- **Instant first paint**: The last complete session snapshot is cached per device (`session-cache`, write-throttled to ≥ 20s), so reopening the app draws the full list immediately.
- **Parallel loading**: Active sessions, full sessions (paginated at 200/page), workspaces, Codex project roots, and scratch path are requested in parallel. On a cold start without cache, active sessions render first while full counts wait for completion.
- **Minimal redraws**: Reloads are throttled (≥ 3s gap), status-only live ticks do not trigger full reloads, and lightweight field fingerprints prevent redundant state updates.
- **Diagnostics**: An optional **Show load timings** toggle in **Appearance** settings displays per-step round-trip timings and main-thread lag.

---

## 6. Future Directions

- **Registry import/export**: Portable YAML/JSON export and optional read-only adapters for external project registries.
- **Cold-start zero-request preview**: Hydrating the very first uncached mobile paint directly from Paseo's already-synced active agent store.
- **Navigation & subagent visibility**: Desktop keyboard navigation (`↑`/`↓`/`←`/`→`) and optional subagent display.
