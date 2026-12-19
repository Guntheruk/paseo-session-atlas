# Tiered Session Lifecycle & Dual-Mode Cold Reservoir Design

> Status: **Design Approved (M0 Complete)** · Tracked in Paseo Tasks `SESSIO-2`

This document specifies the **Hot / Warm / Cold** session lifecycle architecture for **Session Atlas** (`session-atlas`), including the dual-mode **Cold Reservoir (`ReservoirAdapter`)** abstraction that keeps the plugin zero-dependency for general users while unlocking full cross-agent, cross-machine, and full-text capabilities when **AgentsView** is configured.

---

## 1. Motivation & Positioning

As users accumulate hundreds of sessions across Codex, Claude Code, and OpenCode, treating the Paseo sidebar as a flat permanent archive creates two problems:

1. **Cognitive overload**: Because Session Atlas intentionally keeps Paseo-archived tabs visible in the sidebar, one-off ("use-and-throw") sessions executed at the project/worktree level pile up alongside long-running threads that the user actively returns to.
2. **Fetch & render overhead**: Session Atlas paginates `paseo.agents.list({ includeArchived: true })` on every refresh. Leaving hundreds of cold sessions inside Paseo increases reload payloads and cache sizes, especially on mobile clients.

**Calibrated positioning**:
- **Paseo + Session Atlas (Hot & Warm)** = Lightweight **working set** for active, high-frequency threads and short-term warm recall.
- **Cold Reservoir (Cold)** = Permanent, full-history storage backed either by **native local agent files** (`native` mode) or **AgentsView** (`agentsview` mode).
- **Session Atlas remains the single unified UI**: Users should not have to switch to an unoptimized external web list just to inspect an older session. Cold sessions can be searched and **temporarily previewed read-only inside Paseo** without polluting Paseo's agent list, and promoted back to Hot with one click only when continuing the conversation.

---

## 2. Three-Tier Lifecycle (Hot / Warm / Cold)

```text
┌─────────────────────────────────────────────────────────────────────────┐
│                        Paseo Working Set                                │
│                                                                         │
│   ┌───────────────────────────┐      Hide       ┌───────────────────┐   │
│   │       Hot (Focus)         │ ──────────────► │   Warm (Hidden)   │   │
│   │  Pinned + Recent Active   │ ◄────────────── │  Atlas archived[] │   │
│   └───────────────────────────┘   Click/Search  └───────────────────┘   │
│                 │                                         │             │
│                 │ Cold Archive (paseo delete)             │ Bulk Prune  │
│                 ▼                                         ▼             │
└─────────────────┼─────────────────────────────────────────┼─────────────┘
                  ▼                                         ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                     Cold Reservoir (ReservoirAdapter)                   │
│       Mode A: Native Provider Storage  |  Mode B: AgentsView API        │
│                                                                         │
│   Search / Browse ──► Read-Only Viewer Screen (client.addScreen)        │
│                             │                                           │
│                             └──► Promote to Hot (paseo import / fork)   │
└─────────────────────────────────────────────────────────────────────────┘
```

| Tier | Stored In | Purpose | Target Scale |
| --- | --- | --- | --- |
| **Hot (Focus)** | Paseo (active / recent) | Pinned threads + recently active high-frequency sessions | ~15–30 visible items |
| **Warm (Hidden)** | Paseo + `organization.json` (`archived[]`) | Recently finished sessions that may be revisited within 1–2 weeks; zero-cost instant resume | Dozens |
| **Cold (Reservoir)** | Removed from Paseo; persisted in native provider files and/or AgentsView | Throwaway project/worktree sessions, long-term history, Web Chat imports, cross-machine history | Unbounded (1,000+) |

---

## 3. Dual-Mode Cold Reservoir (`ReservoirAdapter`)

Cold persistence naturally exists in two forms. Rather than hard-coupling Session Atlas to AgentsView, the server defines a pluggable `ReservoirAdapter` contract (`shared/reservoir.ts`) selected via host settings (`~/.paseo/plugin-settings/session-atlas/reservoir.json`):

| Setting (`mode`) | Backend | Target Audience | Capabilities |
| --- | --- | --- | --- |
| **`off`** | Disabled | Users who only want Hot/Warm sidebar organization | All cold UI entries and Cold Archive actions are hidden/disabled. |
| **`native`** | Read-only local provider storage (Codex `state_*.sqlite` + JSONL first; extensible to Claude JSONL & OpenCode DB) | General Paseo marketplace users (zero external dependencies) | Metadata search (title/project/cwd/ID), local read-only transcript preview, safe Cold Archive, in-place Hot promotion. |
| **`agentsview`** | AgentsView REST API (default `http://127.0.0.1:8080`, configurable URL, 800ms health probe) | Power users running AgentsView (multi-machine sync + Web Chat imports + FTS5) | Full-text message search with highlighted snippets, cross-machine & Web Chat read-only viewing, smart promotion routing. |

### Capability Gating & Safety Guardrails

1. **Zero forced dependency**: When `mode === "off"` or when `mode === "agentsview"` fails its short-timeout health probe (`GET /api/v1/sessions?limit=1`), cold entries degrade cleanly:
   - Sidebar footer `Reservoir` entry: hidden when `off`, shown as disconnected badge when `agentsview` is unreachable.
   - Unified Search: falls back to Hot/Warm metadata search only.
   - **Cold Archive safety lock**: The `Cold Archive (Remove from Paseo)` menu action is **disabled/hidden** whenever no healthy reservoir is backing that session, preventing accidental unrecoverable deletion from Paseo.
2. **Core features stay 100% independent**: Focus/All toggle, recent high-frequency section, time-window auto-folding, pinning, warm hiding, rename sync, workspace policy, and Archive Guard never depend on AgentsView.
3. **Smart Promotion Routing**:
   - Local native session (`codex` / `claude` / supported `opencode`) with existing `cwd` → Primary action: **Promote to Paseo (`paseo import`)**.
   - Cross-machine session, Web Chat import, or missing `cwd` → Primary action degrades cleanly to **New Session with Context Summary** (or Read-Only view).

---

## 4. M0 Technical Verification Findings

Before implementation, key Paseo CLI/daemon and AgentsView behaviors were verified directly on this host (2026-12-19):

### 4.1 `paseo delete <agentId>` Safety Audit (Cold Archive Primitive)

- **Live CLI test**: Imported a disposable probe agent (`5d85224f-018c-452c-8f90-e50d21d3390e`) and ran `paseo delete <id> --json`. Confirmed response `{"deletedCount": 1, "agentIds": [...]}` and immediate removal of `~/.paseo/agents/<dir>/<agentId>.json`.
- **Daemon handler audit (`handleDeleteAgentRequest`)**: Verified execution sequence is strictly:
  1. `closeAgentCommand(agentId)` (closes in-memory runtime)
  2. `agentManager.flush()`
  3. `agentManager.deleteAgentState(agentId)` (clears Paseo-retained timeline/runs state only)
  4. `agentStorage.remove(agentId)` (removes Paseo agent JSON)
  5. `agentManager.notifyAgentRemoved(knownAgent)`
- **Safety conclusions**:
  - `paseo delete` does **NOT** call `archiveAgentForClose` and does **NOT** trigger Codex `thread/archive`.
  - `paseo delete` does **NOT** delete underlying provider files (`~/.codex/sessions/*.jsonl`, `~/.claude/projects/*.jsonl`, `~/.local/share/opencode`) or AgentsView records.
  - **Guardrail**: Never cold-archive a `running` agent silently (require explicit confirmation or block while running). After deletion, prune the removed `agentId` from `organization.json` (`pinnedSessions` / `archived` / order lists).

### 4.2 Multi-Provider `paseo import` Verification (Hot Promotion Primitive)

| Provider | Probe Result | Promotion Strategy |
| --- | --- | --- |
| **`codex`** | Supported (`thread/resume` validates UUID via `codex app-server`) | Direct `paseo import <id> --provider codex --cwd <dir>` + label/title sync (already proven in `server/codex-import.ts`). |
| **`claude`** | Supported (`paseo import <id> --provider claude --cwd <dir>` creates agent) | Direct `paseo import`; because Claude does not reject unknown IDs up front, Session Atlas must validate local session existence & `cwd` before promoting. |
| **`opencode`** | Invokes OpenCode transport (returned `Transport` error on synthetic non-existent ID) | Validate with real local `ses_*` ID during M2; if unavailable in a given environment, fall back to **New Session with Context**. |
| **Web Chat / Remote Machine** | Not locally importable | Read-only preview + **New Session with Context**. |

### 4.3 AgentsView REST API & Paseo Plugin SDK Verification

- **AgentsView endpoints verified live on `http://127.0.0.1:8080/api/v1/`**:
  - `GET /api/v1/sessions` — returns unified metadata (`id`, `project`, `agent`, `machine`, `display_name`, `first_message`, `started_at`, `ended_at`, `message_count`, `user_message_count`, `cwd`, `pr_links`).
  - `GET /api/v1/sessions/{id}` — additionally exposes `local_source` (`boolean`) and `source_session_id` (populated for Claude sessions).
  - `GET /api/v1/search?q=...` — returns full-text message matches with `<mark>` highlighted snippets.
  - `GET /api/v1/sessions/{id}/messages` — returns paginated transcript messages (`ordinal`, `role`, `content`, `thinking_text`, `has_tool_use`, `timestamp`).
- **Upstream vs. Fork ID Normalization & Local-Existence Verification**:
  - Upstream AgentsView omits `host~` prefixes for local sessions (`codex:<uuid>`, `opencode:<ses_...>`, `<uuid>` for Claude), whereas forked multi-machine builds prefix `host~` (`kevin-mac~codex:<uuid>`, `kevin-mac~<uuid>`).
  - Native session ID extraction is normalized deterministically for **both** upstream and fork formats:
    1. Prefer `source_session_id` when present.
    2. Strip optional `host~` prefix (`id.includes("~") ? id.slice(id.indexOf("~") + 1) : id`).
    3. Strip optional `${agent}:` prefix when present.
  - **Scenario 1 (Native Import) vs. Scenario 2 (Context Handoff)** is never decided by hostname string matching alone:
    1. Reject in-place import immediately if `local_source === false`, or `agent` is not a local Paseo-importable provider (e.g., `chatgpt`, `gemini-apps`, `hermes`, `deepseek-harness`), or `mappedCwd` does not exist.
    2. Perform a fast local-existence check against the provider's native store (e.g., Codex `state_*.sqlite`, Claude `~/.claude/projects/` JSONL, OpenCode local store) before offering **Promote (`paseo import`)**; otherwise automatically present **New Session with Context Handoff**.
- **Paseo Plugin SDK (`@getpaseo/plugin`) verified**:
  - `client.addScreen({ id, title, Component })` + `client.openScreen({ screenId, params })` (available directly on `PluginClientContext`) supports opening a full in-Paseo **Cold Session Read-Only Viewer** screen from the sidebar or search modal without creating a Paseo agent.
  - `client.addAction` / `client.addKeybinding` / `client.addHeaderButton` are available for quick search shortcuts and optional header actions.

---

## 5. UX & Interaction Design

1. **Sidebar Segmented View (`Focus` / `All`)**:
   - **Focus (`焦点`)**: Shows `Pinned`, `Recent Active` (flat cross-project Top N within configurable window, e.g. 7 days), and compact project quick-launch rows (`+` opens default workspace/worktree). Older sessions auto-collapse behind `Earlier N sessions`.
   - **All (`全部`)**: Full project tree with per-project `View Cold History ›` link when a reservoir is active.
   - **Footer**: Collapsible `Hidden · Warm Archive (N)` + `Reservoir · AgentsView / Native (N) ›` entry.
2. **Unified Quick Search**:
   - Scope pills: `All` | `Paseo Working Set` | `Cold Reservoir` (hidden when reservoir is off).
   - Hot/Warm results open or restore directly in Paseo; Cold results show highlighted snippets and open in the **Cold Session Read-Only Viewer**.
   - Also fixes the Codex Import dialog search bug (`client/model/import-model.ts`: include `t.id` in search haystack and surface a hint when matches exist under already-imported threads).
3. **In-Paseo Cold Session Read-Only Viewer (`addScreen`)**:
   - Distinct cool-accent header banner indicating `Cold · Read-Only Preview` (does not occupy Paseo's agent list), provider, project, date, and `cwd`.
   - Collapsible tool-call / thinking blocks for clean reading.
   - Top-right primary action: **Promote to Paseo** (or **New Session with Context** for non-importable sources) + **Close**.
4. **Warm vs. Cold Demotion & Bulk Cleanup**:
   - Context menu (`⋯`) separates `Hide (Warm Archive)` from `Cold Archive (Remove from Paseo)`.
   - Settings / top menu provides a **Bulk Cold Archive** wizard filtering by criteria (e.g., hidden > 14 days, Paseo-archived > 14 days, inactive > 30 days & unpinned).

---

## 6. Mobile & High-Latency Performance Budget

Because Session Atlas's server runs co-located with local provider files and AgentsView (`~5–15ms` local query), mobile latency is governed strictly by RPC round trips and payload size:

1. **Zero cold-start overhead**: Initial sidebar load never queries the cold reservoir. Cold archiving actually *reduces* Paseo's agent count, making mobile startup faster.
2. **Debounced, bounded search**: Reservoir search debounces `300ms` and returns at most `20` compact metadata rows (`< 10 KB`).
3. **Server-side transcript trimming**: Cold viewer RPC fetches only the latest `20–30` messages by default (`~25 KB`), trims/collapses verbose tool outputs server-side, and loads older pages on demand when scrolling up.
4. **Single-RTT promotion**: Mobile sends one promote RPC; the host executes `paseo import` locally and returns `agentId` for direct navigation.

---

## 7. Module Layout & Phased Delivery Plan

All new code must follow `AGENTS.md` architecture boundaries (`shared/` and `client/model/` free of `@getpaseo/plugin/client` runtime imports; server glue accepts injectable `deps`; `en` and `zhCN` i18n strictly in sync).

### Planned Modules

- `shared/reservoir.ts` — `ReservoirMode`, `ReservoirStatus`, `ColdSessionSummary`, `ColdMessage`, and typed RPC contracts (`reservoir.status`, `reservoir.list`, `reservoir.search`, `reservoir.messages`, `reservoir.promote`, `reservoir.coldArchive`).
- `server/reservoir.ts` — Mode router, capability gating, `paseo delete` cold-archive executor (with `running` guard), and `paseo import` promoter.
- `server/reservoir-agentsview.ts` — AgentsView HTTP adapter (health probe, pagination, FTS5 search, message trimming).
- `server/reservoir-native.ts` — Native provider read-only adapter (reusing Codex SQLite/JSONL first, extensible to Claude/OpenCode).
- `client/model/focus.ts` — Pure Focus/Recent ranking and time-window auto-folding logic.
- `client/screens/cold-viewer-screen.tsx` — In-Paseo read-only transcript viewer registered via `client.addScreen`.
- `client/screens/reservoir-screen.tsx` — Settings screen (`Off` / `Native` / `AgentsView` selector, URL config, connection test, bulk cleanup trigger).

### Delivery Milestones

- **M0 (Done)**: Verified `paseo delete` safety, multi-provider `paseo import` behavior, AgentsView APIs, and Paseo `addScreen` SDK; finalized this design doc.
- **M1 (Focus & Quick Fixes)**: Fix Codex import UUID search + already-imported match hint; implement sidebar `Focus` / `All` toggle, Recent Active section, and time-window auto-folding.
- **M2 (Dual-Mode Reservoir & Read-Only Viewer)**: Implement `shared/reservoir.ts`, `server/reservoir-agentsview.ts` (+ initial `native` Codex adapter), unified search reservoir tab, and `cold-viewer-screen.tsx` with one-click Promote.
- **M3 (Cold Archive & Bulk Cleanup)**: Add single-session Cold Archive action (capability-gated), `organization.json` ID pruning, and Bulk Cold Archive cleanup wizard.
