# Session Atlas (Paseo Plugin)

English | [简体中文](./README.zh-CN.md)

> **Moving from Codex Desktop or Claude Desktop to Paseo?** Session Atlas brings the familiar project-grouped, always-there session list you expect — across Codex, Claude Code, and OpenCode, synced between desktop and mobile.

A project-organized multi-agent session sidebar plugin for [Paseo](https://paseo.sh) (Plugin ID: `session-atlas`, package: `paseo-session-atlas`).

### Why Session Atlas?
- **Familiar mental model**: Browse by project instead of juggling workspaces; closing a tab never makes a conversation vanish from your sidebar, and clicking an archived session restores it automatically.
- **Smooth Codex Desktop migration**: Read-only scan and import of existing Codex threads with project labels, path mappings for moved folders, label/title repair, and safe undo.
- **Keep both worlds in sync**: Rename once to sync back to Codex, Claude Code, and OpenCode; optionally enable Archive Guard so closing tabs in Paseo never archives your threads in Codex.

---

## Features

### 1. Focus & All Dual-View Session Sidebar
- **Focus vs. All toggle**: Pin the top toolbar and `[ Focus | All ]` switcher above the scroll area. **Focus** organizes active work into **Pinned** plus mutually exclusive, configurable time buckets (default `3d / 7d / 14d / 30d`, customizable in Appearance settings) with an **Include pinned sessions** toggle and a draggable floating scroll-to-top button. **All** preserves the full **Pinned**, **Projects**, and **Hidden** tree with activity/name/manual sorting.
- **Automatic project resolution** (highest priority first):
  1. Manual session move
  2. Import labels (`codexGroup` / `codexProject`)
  3. Paseo project of the session's workspace (worktrees inherit their source project)
  4. Longest matching project root directory
  5. Configurable scratch directory → `(No project)`
- **Name normalization**: Matches project names and aliases case-insensitively while ignoring `-` and `_` (e.g., `PT-002` and `pt_002`).
- **Aggregated status dots**: Collapsed zones and projects surface the highest-priority status dot (needs input > error > running).
- **Seamless restore**: Closing a tab never removes a session from the list; clicking a Paseo-archived session restores it automatically.

### 2. In-Place Organization & Project Registry
- Use `⋯` on any project or session row to pin, hide, rename, merge projects, manage aliases and root directories, mark non-projects, move sessions, or copy titles/IDs.
- Use the top **Organization rules** button to inspect, undo, or prune stale move rules.
- Organization state and registry rules live in Paseo **host-wide settings**, syncing automatically across desktop and mobile clients.

### 3. Cross-Agent Rename Sync & Live Titles
- Renaming a session updates Paseo first and syncs the title back to the underlying provider:
  - **Codex** via `codex app-server` (`thread/name/set`)
  - **Claude Code** by appending a standard title entry to the session JSONL
  - **OpenCode** via the `opencode` CLI
  - Other providers keep the Paseo rename and report that sync is unsupported.
- Titles updated elsewhere (such as in a Paseo tab, CLI/MCP, or by auto-title plugins like Better Paseo) refresh immediately in the sidebar via live daemon updates and are automatically synced back to the owning coding agent (Codex, Claude Code, or OpenCode) through a shared `ProviderRenamer` adapter registry.

### 4. Unified Fast Search & Dual-Mode Cold Reservoir
- **Working-set search**: Searches all Paseo sessions (including pinned, hidden, and archived) across title, project, workspace, directory, provider, Paseo ID, and provider session ID. Multi-word, order-independent, separator-insensitive (`pt002` matches `PT-002`). Picking a result opens the session, expands any collapsed zone/project, switches out of Focus if needed, and scrolls to the row.
- **Dual-mode Cold Reservoir (off by default)**: Configure **Settings → Cold Reservoir** to choose **Off**, **Local Native** (zero-dependency read-only Codex & Claude Code scan with per-source switches), or **AgentsView** (full-text FTS5 search, direct ID lookup, cross-machine & Web Chat history).
- **In-Paseo Cold Read-Only Viewer & Promotion**: Clicking any cold session opens a dedicated read-only viewer inside Paseo without adding a session to your sidebar. Local native sessions promote back into Paseo in one click (`paseo import`); cross-machine and Web Chat sessions offer one-click **Copy handoff context**.
- **Single & Bulk Cold Archive**: When a reservoir is connected, safely remove finished sessions from Paseo (`paseo delete` wrapper only; underlying provider files and reservoir remain intact) via the session `⋯` menu or the toolbar **Bulk cold archive** wizard (`Hidden > 14d`, `Paseo archived > 14d`, `Unpinned & > 30d`).

### 5. Session Import, Repair & Undo
- **Read-only scanner**: Reads Codex's `state_*.sqlite` and `.codex-global-state.json` read-only with schema validation, grouping unimported threads by project. Supports filtering by thread UUID and surfaces a one-tap hint when already-imported threads match your query.
- **Path prefix mappings**: Handle moved directories by mapping old prefixes to new ones (longest full-segment match) without mutating Codex data.
- **Repair**: Backfill missing project labels (and optionally sync titles) on sessions imported through other means.
- **History & safe undo**: Keeps the last 50 import batches; undoing archives imported sessions in Paseo (never deletes) and restores Codex threads that Paseo archived as a side effect.

### 6. Codex Archive Guard
- Off by default. When enabled, watches `agent.archive.after` and restores matching Codex threads via `codex app-server` so closing tabs in Paseo does not archive your threads in Codex.
- Configurable scope (all Codex sessions vs. `source=codex` imported sessions) and custom `codex` binary path.

### 7. Default Workspace, Workspace Headers & Optional Duplicate Controls
- Clicking **+** on a project row ("New in default workspace") directly opens that project's default workspace (creating it if needed and focusing any existing draft or new-tab panel so you can use Paseo's native composer); **(No project)** **+** uses a configurable scratch directory (default `~/Documents/Agents/scratch`).
- When **Group by workspace** is enabled, workspace headers distinguish worktrees (`GitBranch` icon) from plain workspaces (`Layers` icon) and are clickable to jump straight to that workspace.
- Optional settings (both off by default, worktrees never restricted): **Notify on duplicate workspace names** sends a reminder when a new workspace shares a name with an existing one; **Block duplicate plain workspaces** prevents creating a second plain workspace for the same directory.

### 8. Appearance, Mobile Performance & i18n
- Live-preview appearance settings for zone/project/session font sizes, colors, and row spacing.
- Per-device instant-open cache + parallel paginated background refresh + optional load-timing diagnostics.
- Follows Paseo's app language with built-in **English** and **Simplified Chinese** (`zh-CN`) translations.

---

## Installation & Usage

### Requirements
- Paseo `>= 0.21.2` (host and app)
- Node.js `>= 22.17` for running tests locally

### Install

From a local directory:

```bash
paseo plugin install /path/to/paseo-session-atlas
```

Or from GitHub:

```bash
paseo plugin install https://github.com/kevin-wangzefeng/paseo-session-atlas.git
```

After enabling:
1. Switch the Paseo sidebar view to **Session Atlas**.
2. Click the settings icon in the sidebar toolbar to configure **Appearance**, **New Workspace**, **Archive Guard**, and **Cold Reservoir**.

---

## Project Structure

```text
├── index.client.tsx          # Client plugin entry (sidebar view + cold viewer screen + 4 settings screens)
├── index.server.ts           # Server plugin entry (RPC handlers, hooks, host settings)
├── paseo-plugin.json         # Plugin manifest (with en / zh-CN translations)
├── OVERVIEW.md               # Marketplace overview (English)
├── OVERVIEW.zh-CN.md         # Marketplace overview (Simplified Chinese)
├── AGENTS.md                 # Repository architecture & contributor guardrails
├── assets/                   # Marketplace icon & localized EN / zh-CN screenshots
├── client/                   # Layered client code
│   ├── i18n-resources.ts     # Pure en / zh-CN translation dictionaries
│   ├── i18n.ts               # Paseo defineTranslations / useTranslation wrapper
│   ├── model/                # Pure models, rules, resolvers, and data loader
│   ├── hooks/                # React hooks (use-sessions.ts)
│   ├── components/           # Sidebar view, rows, controls, menus, and dialogs
│   └── screens/              # Settings screens (Appearance / New Workspace / Archive Guard)
├── server/                   # Server logic (Codex import, RPC, Archive Guard, rename sync, policy hooks)
├── shared/                   # Shared RPC contracts, Zod settings schemas, and helpers
├── tests/                    # Native Node unit tests (node:test)
└── docs/                     # Design notes
```

---

## Development & Testing

```bash
npm install
npm run typecheck
npm test
npm run test:coverage
```

---

## Notes & Data Paths

1. **Hidden vs. Paseo Archive**: Hiding a session/project in Session Atlas only hides it in the sidebar (synced via host-wide `organization` settings); it does not archive or delete sessions in Paseo.
2. **Archive Guard is off by default**: Ensure `codex` is available on the host (or set its path in Archive Guard settings). Inspect logs with `paseo plugin logs session-atlas`.
3. **Duplicate workspace blocking is off by default**: Enabling it overrides Paseo's default behavior for plain directories; worktrees are never blocked.
4. **Read-only Codex access**: If a Codex update changes its SQLite schema, the importer reports missing columns safely instead of writing bad data.
5. **Metadata-only search**: Search matches session metadata fields only, not message bodies.
6. **Storage locations**:
   - Host settings: `~/.paseo/plugin-settings/session-atlas/`
   - Import undo log: `~/.paseo/plugin-data/session-atlas/import-log.json` (with fallback read from legacy `codex-sidebar` path)
   - Device preferences & cache: stored per client device (`codex-sessions`, `session-cache`).

## Contributing

Contributions, bug reports, and ideas are welcome! See [CONTRIBUTING.md](./CONTRIBUTING.md) ([简体中文](./CONTRIBUTING.zh-CN.md)) for local setup, conventions, and PR guidelines.

## License

[MIT](./LICENSE)
