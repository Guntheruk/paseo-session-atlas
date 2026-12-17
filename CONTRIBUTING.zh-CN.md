# 参与贡献（Session Atlas）

[English](./CONTRIBUTING.md) | 简体中文

感谢你对 **Session Atlas** 感兴趣！这是我为了让自己从 Codex Desktop / Claude Desktop 平滑切到 Paseo 而顺手做的一个个人 side project，非常欢迎各种形式的参与和改进。

> **维护说明**：因为是业余维护的 side project，回复不一定及时，但每一个 Issue 和 PR 我都会认真看。

## 欢迎的贡献方式

不必一上来就写大功能，下面这些都非常欢迎：

- **Bug 反馈与真实使用体验**：边界场景报错、移动端布局问题，或 Codex / Claude Code / OpenCode 适配上的怪异行为。
- **新 Agent Provider 适配**：比如把跨 Agent 重命名同步扩展到更多 Provider。
- **UI / 交互与移动端打磨**：侧边栏、全局搜索、设置页等顺手度提升。
- **测试与文档补充**：在 `tests/` 补充单元测试，或改进中英文文档。

如果是较大的新功能或架构调整，建议先开一个 Issue 对齐思路，避免白写代码；Bug 修复、文案修正和小改进可以直接提 PR。

## 本地开发环境

### 环境要求
- [Paseo](https://paseo.sh) `>= 0.21.2`（主机 Daemon 与客户端 App）
- Node.js `>= 22.17`（使用内置 `node:test` 与 `--experimental-strip-types`）

### 本地运行与调试

```bash
git clone https://github.com/kevin-wangzefeng/paseo-session-atlas.git
cd paseo-session-atlas
npm install

# 将本地目录安装到当前 Paseo Daemon
paseo plugin install "$(pwd)"
```

修改代码后，在 Paseo 中重载插件并查看日志：

```bash
paseo plugin reload session-atlas
paseo plugin logs session-atlas
```

## 架构与开发约定

改代码前请先快速浏览 **[AGENTS.md](./AGENTS.md)**，里面记录了仓库目录分层和主要约定，包括：

- `client/model/`、`client/i18n-resources.ts` 和 `shared/` 不引入 `@getpaseo/plugin/client` 的运行时导出（仅使用 `import type`），保证单测在纯 Node 环境下快速运行。
- `client/i18n-resources.ts` 中的 `en` 与 `zhCN` 字典 key 及占位符保持同步（由 `tests/i18n.test.ts` 自动校验）。
- 对 Codex 本地文件（`state_*.sqlite`、`.codex-global-state.json`）保持**只读**，不做任何写入。
- 保留内部哨兵分组键（如 `(无项目)`、`其他`）以及历史 `codex-sidebar` 路径的兼容读取逻辑。

## 提交 PR 前检查清单

1. 运行类型检查与全部单元测试：
   ```bash
   npm run typecheck
   npm test
   ```
2. 为新增逻辑或修复的 Bug 在 `tests/` 下补充单元测试。
3. 涉及用户可见文案时，同步更新 `client/i18n-resources.ts` 中的中英文词条。
4. 涉及主要面向用户的功能变更时，同步更新 `README.md`、`README.zh-CN.md`、`OVERVIEW.md` 与 `OVERVIEW.zh-CN.md`。
5. 保持提交记录整洁（推荐使用 `git commit -s`）。
6. 在 PR 描述中简要说明**改动背景**、**主要变更**，如果涉及 UI 变化请附上截图。

再次感谢一起把 Session Atlas 做得更好用！
