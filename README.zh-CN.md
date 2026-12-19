# Session Atlas (Paseo 插件)

[English](./README.md) | 简体中文

> **从 Codex 桌面 App 或 Claude 桌面 App 迁移到 Paseo？** Session Atlas 为你还原熟悉的项目制、会话常驻侧边栏体验——统一管理 Codex、Claude Code、OpenCode 会话，并在桌面与手机端实时同步。

面向 [Paseo](https://paseo.sh) 的项目制多 Agent 会话侧边栏插件（Plugin ID: `session-atlas`，仓库名：`paseo-session-atlas`）。

### 为什么选择 Session Atlas？
- **零切换成本的使用心智**：按项目浏览全部会话，关闭标签页不会让对话从列表里消失，点开被归档的会话即可自动无感恢复。
- **平滑迁移 Codex 桌面端历史**：只读扫描导入历史线程、自动保留项目标签、支持已迁移目录的路径映射、标签修复与安全撤销。
- **两边保持一致**：重命名一次自动同步回 Codex、Claude Code 与 OpenCode；可选开启「归档守护」，避免 Paseo 关标签误归档 Codex 线程。

---

## 核心功能

### 1. 焦点 / 全部双视角项目制侧边栏
- **焦点与全部双视角**：顶部工具栏与 `[ 焦点 | 全部 ]` 切换固定不随滚动消失。**焦点**模式将高频工作组织为「置顶 + 可配置互斥时间桶（默认 `3天 / 7天 / 14天 / 30天`，可在外观设置自定义天数）」，支持「包含置顶会话」开关与右下角可拖动的一键回顶部按钮；**全部**模式保留完整的「置顶」「项目」「已隐藏」三区项目树与拖拽/名称/活跃度排序。
- **自动归属解析**：按以下优先级自动归类会话：
  1. 手动移动到的项目
  2. 导入标签（`codexGroup` / `codexProject`）
  3. 所在 Workspace 所属的 Paseo 项目（worktree 取源项目）
  4. 工作目录匹配项目根目录（最长前缀）
  5. 暂存目录 → `(无项目)`
- **名称归一化**：匹配项目名与别名时忽略大小写及 `-` / `_`（如 `PT-002` 与 `pt_002` 视为同一项目）。
- **状态汇总圆点**：折叠的项目或区域会按优先级汇总状态圆点（需要输入 > 失败 > 运行中）。
- **无感恢复归档会话**：关闭标签页不会把会话从列表移除；点击已被 Paseo 归档的会话时自动恢复（包括在原 workspace 被关闭时从目录重新打开）。

### 2. 就地整理与项目注册表
- 在项目行或会话行点击 `⋯` 即可就地整理：
  - **项目**：置顶、隐藏、重命名、管理别名、绑定目录、合并到其他项目、标记为「不是项目」。
  - **会话**：重命名、置顶、隐藏、移动到项目、复制标题或会话 ID。
- 顶部提供「整理规则」总览弹层，可集中查看并撤销规则，或一键清理已不存在会话的移动记录。
- 组织状态（置顶、隐藏、排序）与项目注册表规则均存储在 Paseo **主机级设置**中，跨桌面端与移动端自动一致。

### 3. 跨 Agent 重命名同步与实时标题
- 在侧边栏重命名会话时，会先更新 Paseo 标题，再按 Provider 自动同步回对应 Agent：
  - **Codex**：通过 `codex app-server` 调用 `thread/name/set`
  - **Claude Code**：向对应会话 JSONL 追加标准标题记录
  - **OpenCode**：通过 `opencode` CLI 同步
  - 其他 Provider 会保留 Paseo 改名并提示暂不支持回写，不视为失败。
- 外部触发的标题变更（如在 Paseo 标签页改名、CLI/MCP 改名，或由 Better Paseo 等自动命名插件生成标题）不仅会通过实时订阅立即刷新侧边栏，还会在服务端通过统一的 `ProviderRenamer` 适配器层自动回写到对应的 Coding Agent（Codex / Claude Code / OpenCode）。

### 4. 统一快搜与双形态冷储备库（Hot / Warm / Cold）
- **工作集快搜**：覆盖 Paseo 全部会话（包括置顶、隐藏与已归档），匹配标题、项目名、Workspace、目录、Provider、Paseo ID 与 Provider 会话 ID；支持多词任意顺序与忽略分隔符（如 `pt002` 匹配 `PT-002`），选中后自动展开折叠区域并滚动定位。
- **双形态冷储备库（默认关闭）**：在 **设置 → 冷储备库** 中自由选择 **关闭**、**本机原生**（零外部依赖，支持勾选 Codex / Claude Code 只读扫描）或 **AgentsView**（支持 FTS5 正文全文检索、会话 ID 直查、跨机器与 Web Chat 历史）。
- **Paseo 内冷会话只读预览与升温**：点击冷会话直接在 Paseo 主区打开只读阅读页，不污染侧边栏；本机原生会话支持一键 **「升温到 Paseo 继续聊」**（`paseo import`），跨机器与 Web Chat 会话支持一键 **「复制接力上下文」**。
- **单条与批量冷归档**：储备库连通时，可在会话 `⋯` 菜单或顶栏 **批量冷归档** 向导（`已隐藏 > 14天` / `Paseo 已归档 > 14天` / `未置顶且 > 30天`）中经二次确认将用完即抛的会话安全移出 Paseo（仅移除 Paseo 外壳，底层会话文件与储备库完整保留）。

### 5. 会话导入、修复与撤销
- **只读扫描导入**：只读打开 Codex 目录下的 `state_*.sqlite` 与 `.codex-global-state.json`，按项目分组列出尚未导入 Paseo 的会话；支持按线程 UUID 检索，并在「只显示未导入」模式下提示已导入匹配项，勾选后通过 `paseo import` 导入并写入标题与项目标签。
- **目录映射**：支持为已迁移的目录配置路径前缀映射规则（按完整路径段最长前缀匹配），导入到映射后的新目录，不修改 Codex 原数据。
- **修复已导入会话**：为经由其他途径导入的会话补齐缺失的项目标签，按需同步 Codex 标题。
- **导入记录与撤销**：保留最近 50 次导入记录；撤销会在 Paseo 中归档本次导入的会话（不删除数据），并通过 `codex app-server` 自动还原在 Codex 中被连带归档的线程（导入前本就归档的线程保持原样）。

### 6. Codex 归档守护（Archive Guard）
- 在 Paseo 中关闭标签页或归档会话时，Paseo 可能会连带归档对应的 Codex 线程。
- 开启「归档守护」后，插件会监听 `agent.archive.after`，自动调用 `codex app-server` 恢复被连带归档的 Codex 线程。
- 支持配置作用范围（全部 Codex 会话 / 仅通过标签识别的导入会话）和自定义 `codex` 可执行文件路径。

### 7. 默认 Workspace、工作区直达与可选防重复开关
- 点击项目行 `+`（「在默认工作区中新建」）直接打开该项目的默认 Workspace（优先复用已有普通 Workspace，不存在时自动创建并标记；若工作区中已有草稿页或新建标签页则自动聚焦，便于直接使用 Paseo 原生新建界面）。
- `(无项目)` 行 `+` 使用可配置的暂存目录（默认 `~/Documents/Agents/scratch`，不存在时自动创建）。
- 开启「按 Workspace 分层」时，分组标题行会以图标区分普通 Workspace（`Layers`）与 git worktree（`GitBranch`），点击即可直达对应工作区。
- 两个可选开关（均默认关闭，worktree 永不受限）：
  1. **新建重名 Workspace 提醒**：当新建 Workspace 与已有 Workspace 重名时发送提醒通知。
  2. **同目录重复普通 Workspace 拦截**：开启后阻止为已有普通 Workspace 的目录再次创建普通 Workspace。

### 8. 外观定制、移动端优化与多语言
- 在「外观」设置页可调整区域 / 项目 / 会话三级字号、颜色与行距，并提供实时样例预览。
- 针对移动端高延迟连接优化：设备端缓存上次会话列表实现秒开，后台并行分页拉取最新数据；支持开启「显示加载耗时」排查性能。
- 跟随 Paseo 应用语言自动切换 **英文 / 简体中文**。

---

## 安装与使用

### 环境要求
- Paseo `>= 0.21.2`（主机与客户端 App）
- 开发 / 运行测试需要 Node.js `>= 22.17`

### 安装插件
本地源码安装（开发或自用）：

```bash
paseo plugin install /path/to/paseo-session-atlas
```

或推送到 GitHub 后通过 Git 仓库安装：

```bash
paseo plugin install https://github.com/kevin-wangzefeng/paseo-session-atlas.git
```

安装并启用后：
1. 在 Paseo 侧边栏切换到「Session Atlas」视图。
2. 点击侧边栏顶部的设置图标，可进入四个设置页：
   - **外观**：字号、颜色、行距、焦点时间桶天数、加载耗时诊断开关
   - **新建 workspace**：重复普通 Workspace 拦截开关、暂存目录配置
   - **归档守护**：开启/关闭 Codex 归档守护、范围与 `codex` 路径
   - **冷储备库**：切换关闭 / 本机原生（Codex、Claude Code）/ AgentsView 储备库与连接测试

---

## 目录结构

```text
├── index.client.tsx          # 客户端插件入口（侧边栏视图 + 冷会话预览页 + 4 个设置页）
├── index.server.ts           # 服务端插件入口（RPC + Hook + 主机级设置注册）
├── paseo-plugin.json         # Paseo 插件清单（含 en / zh-CN 翻译）
├── OVERVIEW.md               # 插件市场简介（英文）
├── OVERVIEW.zh-CN.md         # 插件市场简介（简体中文）
├── AGENTS.md                 # 仓库架构分层与贡献规范
├── assets/                   # 插件市场图标与中英文截图
├── client/                   # 客户端分层目录
│   ├── i18n-resources.ts     # 纯 TS 中英双语字典
│   ├── i18n.ts               # Paseo defineTranslations / useTranslation 封装
│   ├── model/                # 纯数据模型、业务规则与加载编排（高单测覆盖）
│   ├── hooks/                # React Hooks（如 use-sessions.ts）
│   ├── components/           # 侧边栏视图、行组件、基础控件与弹层菜单
│   └── screens/              # 插件设置页（外观 / 新建 workspace / 归档守护）
├── server/                   # 服务端逻辑（Codex 导入、RPC、归档守护、重命名同步、策略 Hook）
├── shared/                   # 客户端/服务端共享的 RPC 定义、Settings Schema 与纯工具
├── tests/                    # Node 原生单元测试（node:test）
└── docs/                     # 设计文档（项目注册表与实施记录）
```

---

## 开发与测试

```bash
# 安装依赖
npm install

# TypeScript 类型检查
npm run typecheck

# 运行全部单元测试
npm test

# 运行单元测试并输出覆盖率报告
npm run test:coverage
```

---

## 注意事项

1. **「隐藏」与 Paseo 归档不同**：侧边栏中的隐藏仅影响列表展示（同步到主机级 `organization` 设置），不会在 Paseo 中归档或删除会话。
2. **归档守护默认关闭**：开启前请确认主机上存在可用的 `codex` CLI（若不在常见路径，可在「归档守护」设置页手动指定路径）。每次处理结果会写入插件日志，可用 `paseo plugin logs session-atlas` 查看。
3. **阻止重复 Workspace 开关**：位于「新建 workspace」设置页，默认关闭。开启后会拦截同目录的非 worktree 重复创建请求，这与 Paseo 默认行为不同，请按需开启。
4. **Codex 内部文件只读假设**：导入与项目清单依赖 Codex 的 `state_*.sqlite` 和 `.codex-global-state.json`。插件仅以只读方式读取；若 Codex 升级更改表结构，导入界面会明确提示缺失列并安全降级，不会写入错误数据。
5. **搜索范围**：搜索弹窗只检索会话元数据（标题、项目、Workspace、目录、Provider、ID），不检索会话内部的聊天正文。
6. **数据与配置路径**：
   - 主机级设置：`~/.paseo/plugin-settings/session-atlas/`（`organization.json`、`registry.json`、`archive-guard.json` 等）
   - 导入撤销日志：`~/.paseo/plugin-data/session-atlas/import-log.json`（兼容读取早期 `codex-sidebar` 路径）
   - 设备端偏好与首屏缓存：保存在各客户端设备的 Paseo 插件设置中（`codex-sessions`、`session-cache`）。

## 参与贡献

欢迎提交 Issue、反馈使用体验或直接提 PR！本地开发流程、架构约定和提交流程请见 [CONTRIBUTING.zh-CN.md](./CONTRIBUTING.zh-CN.md)（[English](./CONTRIBUTING.md)）。

## 许可证

[MIT](./LICENSE)
