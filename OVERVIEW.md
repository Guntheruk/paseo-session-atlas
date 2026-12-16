Session Atlas replaces the Paseo sidebar with a project-organized, Codex-desktop-style multi-agent session list.

Sessions are organized into Pinned, Projects, and Hidden zones, synced across devices via host-wide settings (`organization` and `registry`). Project membership is resolved automatically from manual moves, import labels (`codexGroup` / `codexProject`), workspace project, longest matching project root, and a configurable scratch directory, with case- and separator-insensitive name normalization.

Selecting a session opens it as a tab and automatically restores sessions that Paseo archived when their tab was closed. Collapsed projects and zones show an aggregated status dot (needs input > error > running).

In-place menus (`⋯`) let you pin, hide, rename, merge projects, manage aliases and root directories, mark non-projects, move sessions, and review or undo rules in one place. Renaming a session updates Paseo and syncs the title back to supported providers (Codex via `codex app-server`, Claude Code JSONL, and OpenCode CLI).

The search popup filters all sessions (including pinned, hidden, and archived) across title, project, workspace, directory, provider, and session IDs with multi-word, separator-insensitive matching, then expands and scrolls to the selected row. It searches metadata only, not message bodies.

The Codex import workflow reads Codex's `state_*.sqlite` (read-only, with schema checks) to import missing sessions with project labels and path prefix mappings, repair labels or titles on already imported sessions, and keep the last 50 batches in `plugin-data/session-atlas/import-log.json` with safe undo (archiving in Paseo while restoring affected Codex threads).

Optional settings screens provide appearance customization with live preview, default workspace and duplicate-workspace protection policies (worktrees are never blocked), and an Archive Guard (off by default) that restores Codex threads if archiving a session in Paseo also archives them in Codex.
