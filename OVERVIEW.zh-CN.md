Session Atlas 为 Paseo 提供了一个按项目组织的会话侧边栏，专门照顾从 **Codex 桌面端** 和 **Claude 桌面端** 迁移过来的使用习惯。

在桌面端 AI 应用中，你习惯按项目浏览所有历史会话、关闭标签页也不会让对话从列表消失。Session Atlas 将这一体验带入 Paseo：把 Codex、Claude Code、OpenCode 等多 Agent 会话统一归入「置顶」「项目」「已隐藏」三区并在桌面与移动端同步；点击被 Paseo 归档的会话时自动无感恢复。

针对从 Codex 桌面端迁移历史会话的场景，插件还内置只读扫描导入（支持迁移目录映射）、安全撤销、可选的「归档守护」（防止 Paseo 关标签连带归档 Codex 线程）以及跨 Agent 重命名同步。

## 启用视图

主机与客户端 App 需使用 Paseo 0.21.2 及以上版本。

1. 打开 **设置 → 侧边栏**。
2. 将 **视图** 切换为 **Session Atlas**。
3. 点击侧边栏顶部的设置图标，可随时进入 **外观**、**新建 workspace** 与 **归档守护** 设置页。

## 项目与会话组织

- **三区结构**：会话分为 **置顶**、**项目**、**已隐藏** 三个区域，支持按智能体活动、名称或手动拖拽排序。
- **自动归属解析**：按以下优先级自动归类——手动移动到项目 → 导入标签（`codexGroup` / `codexProject`）→ 所在 Workspace 所属项目（worktree 跟随源项目）→ 项目根目录最长前缀 → 无项目暂存目录。匹配项目名与别名时忽略大小写及 `-` / `_`。
- **折叠汇总状态**：折叠的区域和项目会按优先级显示状态圆点（需要输入 > 失败 > 运行中）。
- **无感恢复归档会话**：关闭标签页不会把会话从列表移除；点击 Paseo 已归档会话会自动恢复（若原 workspace 已关闭则从目录重新打开）。
- **就地整理（`⋯`）**：支持置顶、隐藏、重命名、合并项目、管理别名与目录、标记「不是项目」、移动会话、复制标题与会话 ID；顶部 **整理规则** 入口可集中查看与撤销。

## 全局搜索与跨 Agent 重命名

- **全局快搜**：覆盖全部会话（含置顶、隐藏与已归档），匹配标题、项目、Workspace、目录、Provider 及会话 ID。支持多词任意顺序与忽略分隔符（如 `pt002` 可匹配 `PT-002`）；选中后自动展开折叠区域并滚动定位。仅搜索元数据，不检索消息正文。
- **重命名同步与实时标题**：无论在 Session Atlas、Paseo 原生标签页、CLI/MCP 还是通过自动命名插件（如 Better Paseo）修改标题，侧边栏都会实时刷新，并自动同步回对应 Agent——已支持 **Codex**（`codex app-server`）、**Claude Code**（会话 JSONL）与 **OpenCode** CLI。

## Codex 导入、归档守护与 Workspace 策略

- **从 Codex 导入**：只读扫描 Codex 的 `state_*.sqlite` 与 `.codex-global-state.json`，按项目勾选导入；支持已迁移目录的路径前缀映射、修复已有导入会话的标签/标题，并在 `plugin-data/session-atlas/import-log.json` 保留最近 50 条记录以支持安全撤销。
- **归档守护（默认关闭）**：开启后监听 Paseo 归档事件，当关闭标签页或归档连带归档 Codex 线程时，自动通过 `codex app-server` 恢复 Codex 侧线程。
- **默认 Workspace 与工作区导航**：点击项目行 **+** 直接打开该项目的默认 Workspace（不存在时自动创建，若其中已有草稿页或新建标签页则自动聚焦；「(无项目)」使用可配置的暂存目录）；开启按 Workspace 分层时，点击任意普通 Workspace 或 Worktree 标题行可直达对应工作区。设置页提供可选的「重名 Workspace 提醒」与「同目录重复普通 Workspace 拦截」开关（均默认关闭，worktree 永不受限）。

## 数据与限制

- 主机级设置（`organization`、`registry`、`archive-guard`、`workspace-policy`、`import-paths`）保存在 `~/.paseo/plugin-settings/session-atlas/`，跨设备自动同步。
- 外观偏好与首屏秒开缓存保存在各客户端设备本地。
- 对 Codex 内部文件严格只读；若 Codex 升级变更表结构，导入界面会明确提示缺失列并安全降级。
- 插件跟随 Paseo 应用语言，支持英文与简体中文。
