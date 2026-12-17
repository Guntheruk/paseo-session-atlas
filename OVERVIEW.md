Session Atlas gives Paseo a project-grouped session sidebar designed to feel immediately familiar if you are moving from **Codex Desktop** or **Claude Desktop**.

Instead of losing track of conversations when tabs close, Session Atlas keeps every Codex, Claude Code, and OpenCode session organized by project across Pinned, Projects, and Hidden zones — synced across desktop, web, and mobile. Clicking a session that Paseo archived when its tab closed restores it automatically.

For users migrating existing work from Codex Desktop, it also includes read-only history import with path mappings, safe undo, an optional Archive Guard so closing tabs in Paseo does not archive your threads in Codex, and rename sync back to Codex, Claude Code, and OpenCode.

## Turn on the view

Use Paseo 0.21.2 or later on both the host and the app.

1. Open **Settings → Sidebar**.
2. Set **View** to **Session Atlas**.
3. Use the settings button at the top of the sidebar to adjust **Appearance**, **New Workspace**, and **Archive Guard**.

## Organize projects and sessions

- **Three zones**: Sessions are grouped into **Pinned**, **Projects**, and **Hidden**, with sorting by activity, name, or manual drag-and-drop.
- **Automatic project resolution**: Resolves project ownership in priority order — manual move, import labels (`codexGroup` / `codexProject`), workspace project (worktrees follow their source project), longest matching project root, and a configurable scratch directory for projectless sessions. Matching ignores case and `-` / `_` separators.
- **Aggregated status dots**: Collapsed zones and projects show a rolled-up status indicator (needs input > error > running).
- **Seamless restore**: Closing a tab never removes a row from the list. Selecting a Paseo-archived session restores it automatically (reopening its workspace from disk if needed).
- **In-place organization (`⋯`)**: Pin, hide, rename, merge projects, manage aliases and root directories, mark non-projects, move sessions, or copy titles and IDs. Open the **Organization rules** button at the top to review or undo rules in one place.

## Search and cross-agent rename

- **Fast search**: Searches all sessions (including pinned, hidden, and archived) across title, project, workspace, directory, provider, and session IDs. Multi-word, order-independent, separator-insensitive (`pt002` finds `PT-002`). Selecting a result opens the session, expands any collapsed zone or project, and scrolls to the row. Searches metadata only, not message bodies.
- **Synced rename & live titles**: Renaming a session from Session Atlas, a Paseo tab, CLI/MCP, or an auto-title plugin (such as Better Paseo) updates the sidebar immediately and syncs the title back to supported providers — **Codex** (`codex app-server`), **Claude Code** (session JSONL), and **OpenCode** CLI.

## Codex import, Archive Guard, and workspace policies

- **Import from Codex**: Reads Codex's `state_*.sqlite` and `.codex-global-state.json` read-only, groups unimported threads by project, supports path prefix mappings for moved folders, repairs missing labels/titles on previously imported sessions, and keeps the last 50 batches in `plugin-data/session-atlas/import-log.json` with safe undo.
- **Archive Guard (off by default)**: When enabled, listens for Paseo archive events and automatically restores matching Codex threads via `codex app-server` if Paseo archived them as a side effect.
- **Default workspace & workspace navigation**: Clicking **+** on a project row opens its default workspace directly (creating it if missing and focusing any open draft or new-tab panel; **(No project)** uses a configurable scratch directory). When grouped by workspace, clicking any workspace or worktree header jumps straight into that workspace. Optional settings (off by default) can send a reminder on duplicate workspace names or block duplicate plain workspaces for the same directory while leaving worktrees unrestricted.

## Data and limits

- Host-wide settings (`organization`, `registry`, `archive-guard`, `workspace-policy`, `import-paths`) live under `~/.paseo/plugin-settings/session-atlas/` and sync across all connected clients.
- Appearance preferences and the instant-open session cache live per device.
- Codex files are always opened read-only; if a Codex update changes the SQLite schema, the importer reports missing columns safely instead of writing bad data.
- The plugin follows Paseo's app language (English and Simplified Chinese).
