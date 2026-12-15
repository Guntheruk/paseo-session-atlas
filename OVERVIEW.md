Codex sessions replaces the sidebar list with a Codex-desktop-style session list.

Sessions are grouped by the `codexGroup` label (falling back to `codexProject`), newest activity first. Sessions without those labels appear under "其他".

Selecting a session opens it as a tab. A session that Paseo archived when its tab was closed is restored first. Closing a tab never removes a row from this list.

The "归档" button hides a session in a collapsed "已归档" group and "还原" brings it back. This state is stored on this device only. It does not archive anything in Paseo.

The list reads agents from the selected host, including archived ones, and refreshes every 15 seconds.

The download icon at the top of the list opens "从 Codex 导入". It reads Codex's session database (`state_*.sqlite` in the Codex home, read-only) and lists the sessions that are not in Paseo yet, grouped by Codex project. Ticked sessions are imported through the `paseo import` command with the Codex title and project labels, in the directory they ran in. Sessions whose directory no longer exists cannot be imported.

"修复已导入的会话" adds missing project labels to sessions that were imported another way, and can set the Codex title; titles are left alone unless asked for. "导入记录与撤销" keeps the last 50 imports in `plugin-data/codex-sidebar/import-log.json` under the Paseo home. Undoing archives the imported sessions in Paseo and deletes nothing. Because archiving in Paseo also archives the same thread in Codex, an undo restores such threads in Codex through `codex app-server` and reads the result back. Sessions that were already archived in Codex before the import are left archived.

The Codex database is Codex's own format. If a Codex update changes it, the import list says which column is missing instead of showing wrong data.

"目录映射" handles sessions whose directory moved. A rule replaces a path prefix (whole path segments only, the longest prefix wins), for example `/old/work` to `/new/work`. The rules are stored on the host and only affect the import list: a session is imported into the mapped directory, which must exist. Nothing in Codex is changed.

The magnifier icon at the top of the list opens a search popup. It looks at every session the plugin lists, including pinned, hidden and archived ones, and matches the title, project, workspace, directory, agent and the Paseo and provider session ids. Several words must all match, in any order; case, spaces, `-`, `_`, `.` and `/` are ignored, so `pt002` finds `PT-002`. With an empty box it lists the most recently active sessions, and Enter opens the first result. Picking a result opens the session, then opens whatever hides its row in the list (a folded zone or project, or the rest of a project) and scrolls to it; a hidden session stays hidden. It searches those fields only, not the messages inside a session.
