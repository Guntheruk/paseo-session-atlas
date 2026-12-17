# Contributing to Session Atlas

English | [简体中文](./CONTRIBUTING.zh-CN.md)

Thanks for your interest in **Session Atlas**! This is a personal side project built to make Paseo feel familiar if you are coming from Codex Desktop or Claude Desktop, and contributions of all sizes are very welcome.

> **Maintainer note:** Because this is a side project, review times may vary — I may not respond immediately, but I read every issue and PR.

## Ways to Contribute

You do not need to submit a huge PR to help out. Especially welcome:

- **Bug reports & real-world feedback**: Broken edge cases, mobile layout glitches, or Codex/Claude/OpenCode quirks.
- **New provider integrations**: For example, extending cross-agent rename sync to additional providers.
- **UI/UX & mobile polish**: Small ergonomic improvements to the sidebar, search, or settings screens.
- **Tests & documentation**: Extra unit tests under `tests/`, or clearer docs in English / Simplified Chinese.

For larger features or architectural changes, please open an issue first to discuss the approach before writing code. For bug fixes, typo fixes, and small improvements, feel free to open a PR directly.

## Local Development Setup

### Prerequisites
- [Paseo](https://paseo.sh) `>= 0.21.2` (host daemon and app)
- Node.js `>= 22.17` (used for native `node:test` and `--experimental-strip-types`)

### Run & Test Locally

```bash
git clone https://github.com/kevin-wangzefeng/paseo-session-atlas.git
cd paseo-session-atlas
npm install

# Install your local checkout into your Paseo daemon
paseo plugin install "$(pwd)"
```

After making changes, reload the plugin in Paseo and check logs if needed:

```bash
paseo plugin reload session-atlas
paseo plugin logs session-atlas
```

## Architecture & Conventions

Before editing code, please read **[AGENTS.md](./AGENTS.md)**. It documents the repository layout and the key conventions we follow, including:

- Keeping `client/model/`, `client/i18n-resources.ts`, and `shared/` free of `@getpaseo/plugin/client` runtime imports so unit tests stay fast in plain Node.
- Keeping `en` and `zhCN` keys in `client/i18n-resources.ts` in sync (checked by `tests/i18n.test.ts`).
- Treating Codex local files (`state_*.sqlite`, `.codex-global-state.json`) as **strictly read-only**.
- Preserving internal sentinel group keys and legacy `codex-sidebar` fallback reads.

## Before Opening a Pull Request

1. Run the verification checks:
   ```bash
   npm run typecheck
   npm test
   ```
2. Add or update unit tests in `tests/` for new logic or bug fixes.
3. If you added user-visible strings, update both `en` and `zhCN` in `client/i18n-resources.ts`.
4. If you changed major user-facing behavior, update `README.md`, `README.zh-CN.md`, `OVERVIEW.md`, and `OVERVIEW.zh-CN.md`.
5. Keep commits clean (using `git commit -s` is appreciated).
6. In your PR description, briefly explain **why** the change is needed, **what** changed, and attach a screenshot if it affects the UI.

Thanks again for helping make Session Atlas better!
