# 项目注册表设计（R1 起）

状态：设计定稿，尚未实现。位置为本地文档，未写入 kevin-brain（需用户许可）。

## 决定
- 存放：第一阶段由插件自有（Paseo 主机级设置，schema 中立、带版本号、可导出）。AgentsView 作为辅助校准来源，只读。
- 收藏：界面统一叫“收藏”（原“置顶”）。项目收藏按来源分别记录（paseo / agentsview），显示取并集；在 Paseo 取消收藏只清 Paseo 侧标记，若 AgentsView 侧仍收藏则提示。不回写 AgentsView。
- 名称归一化：忽略大小写与 `-` `_`，PT-002 与 pt_002 视为同一项目的别名。
- 默认 workspace：与项目同名，用 workspace 元数据标记“默认”，不依赖标题。
- 无项目的新会话：固定暂存目录 `~/Documents/Agents/scratch`（可配置）。

## 项目记录字段
id（稳定）、name、aliases[]、roots[]（带机器标识，默认 kevin-mac）、gitRemotes[]、starred{paseo, agentsview}、hidden、order、defaultWorkspaceId、notProject（渠道类，如 hermes-feishu）。

## 会话归属解析优先级
1. 手动指定（移动到项目）
2. agent 自身显式归属（Codex 项目归属、AgentsView 人工指派）
3. 工作目录匹配注册表根目录（带机器标识，取最长前缀）
4. git remote 匹配
5. 名称归一化匹配别名
6. 未归属 → “(无项目)”

## 来源适配器（只读，只提供线索，只提议新建/合并，不覆盖人工修改）
Codex 状态文件（内部格式，读不到则回退）、Paseo（目录、workspace、标签）、AgentsView（项目身份快照，后续）。

## Paseo 存储边界（已核实）
- 项目层只有名称（`paseo project rename`），无元数据，放不下别名、多根目录、收藏 → 注册表（插件主机级设置）是项目事实来源。
- workspace 有标题和元数据（update_workspace），只存两个轻量标记：所属注册表项目 id、是否默认 workspace（R3 起，R1 不依赖）。
- 会话标签只作为导入线索，不批量回写，不作为归属事实来源（归档会话写入不可靠）。
- Paseo 没有“把已有会话改挂到另一个 workspace”的命令或 SDK（`agent update` 只能改名称、思考选项、标签；`workspaceId` 只读）。历史会话不迁移，归属靠解析得出。

## 会话归属解析（修订，替代上面的优先级）
1. 手动指定（移动到项目）
2. 导入标签 / agent 显式归属
3. 所在 workspace 所属的 Paseo 项目（覆盖“在已有 tab 旁点 +”新建的会话；用项目而非 workspace 标题；worktree 型取源项目），再按名称归一化映射到注册表项目，对不上则以 Paseo 项目名作为“待整理”项目
4. 工作目录匹配注册表根目录（最长前缀）
5. git 仓库名 / remote
6. 暂存目录 → “(无项目)”

未确认：侧边栏视图能否同步读到 workspace → 项目的对照；读不到则由服务端定时同步一份给客户端。

## 新会话进默认 workspace（R3，三层，由软到硬）
1. 引导：项目行“+”永远进该项目同名默认 workspace，没有才创建（先按目录列出已有 workspace，不依赖重复创建）。
2. 提示：`workspace.create.after` 发现目录已有默认 workspace 时提示并标记重复，可一键归档，不阻止。
3. 拦截（设置开关，默认关）：`workspace.create.before` 对“同目录、非 worktree”的重复请求抛错。与 Paseo 默认行为冲突，设置页须写明。worktree 型不拦（并行开发的特殊情况）。
实测前提：钩子能否识别请求入口、应用如何展示钩子抛错，均未验证。

## 历史 workspace 整理（可选）
不动会话，仅统一 workspace 标题为项目名（`paseo workspace rename`）。「环境配置」「Agent记忆方案」各有 2 个 workspace，无法合并，保持原样。

## R1 验收用例
1. 当前会话与 8be30c9b（目录是项目根目录，无标签）→ 环境配置
2. ac6be876（目录是 git 仓库 pt-002，Codex 项目根目录是 ~/Documents/ChatGPT/PT-002）→ PT-002，依赖名称归一化
3. 在已有 tab 旁点“+”新建的会话 → 与该 tab 同项目（经 workspace）
4. 导入的会话 → 继续按标签

## 实施顺序
R1 注册表 + 解析引擎 + Codex/Paseo 适配器（带测试）
R2 项目整理界面（重命名、别名、合并、根目录、不是项目、收藏、隐藏）
R3 默认 workspace + 项目行“+”
R4 行内操作面板（移动到项目 / 复制标题与会话 ID / 收藏 / 隐藏）
R5 导出 YAML 到 kevin-brain + AgentsView 只读适配器
R6 AgentsView fork 采纳注册表并新增 starred_projects（单独立项）

## 借鉴 paseo-project-groups（已确认，先于 R2 实施）
来源：https://github.com/topar12/paseo-project-groups（仅读过 README 与 OVERVIEW，未读源码）。
1. 折叠的项目 / 区域行带汇总状态圆点：需要输入 > 失败 > 运行中 > 无。
2. 侧边栏顶部加设置入口，不必进 设置→插件。（先核实 SDK 是否允许从侧边栏视图打开设置页。）
3. 外观设置页做完整样例预览（区域、项目、会话三级标题 + 行距）。
4. 圆点样式：运行中用明显的活动标记，与完成态区分。
未采用：自定义项目分组容器、父子关系树、关联线（与项目注册表目标不同或场景不符）。
后续可参考：键盘导航、工作区菜单项、Codex 子 agent 的读取方式。

## 实施状态（2026-12-15）
- R1 已完成：归属解析（标签 → workspace 的项目 → 目录 → 目录名 → Paseo 项目名）、Codex 项目清单适配器（服务端只读状态文件）。
- R2 改为就地整理，不做设置页：项目行 / 会话行的 ⋯ 弹层（SDK Modal，窄屏为底部抽屉）。项目：收藏、隐藏、不是项目、重命名（弹窗内）、别名、目录、合并。会话：重命名（弹窗内）、收藏、隐藏、复制标题 / 会话 ID、移动到项目。规则存主机级设置 `registry`（renames / aliases / notProject / roots / moves）。
- 会话重命名：先改 Paseo 标题（服务端调用 `paseo agent update --name`，SDK 的 agent 句柄没有改标题接口），再经 agent 适配器同步到 agent 自身。已实现 Codex（`thread/name/set`，名字落在 `session_index.jsonl` 的 thread_name）；其他 agent 返回“暂不支持同步”，不算失败。
- R3 已完成第一层与第三层：项目行 + 打开默认 workspace（按目录找已有的，没有才创建，并标记元数据 `codex-sidebar.default`）；设置 → 新建 workspace 的开关（默认关）拒绝为已有 workspace 的目录再建普通 workspace。
- R3 补充（2026-12-15）：项目行 + 改为“新建会话”弹层（选 agent、可选首条消息，会话放进默认 workspace，归属由 workspace 自动得出）；「(无项目)」行的 + 使用暂存目录（默认 ~/Documents/Agents/scratch，设置 → 新建 workspace 里可改，目录不存在自动创建，暂存目录下的会话归入无项目）。
- 整理规则总览：侧边栏顶部 ⋯ 旁的“整理规则”弹层，列出并可撤销不是项目、改名、手动移动、别名、目录，可清理已不存在会话的移动记录。
- R3 第二层已完成：workspace.create.after 发现同目录已有普通 workspace 时，给新的打元数据标记 codex-sidebar-duplicate 并发通知（点开直达已有的）；不阻止，worktree 不算。
- 借鉴 paseo-project-groups 的四项已实施：折叠行汇总状态、侧边栏顶部设置入口、设置页整体预览、运行中圆点动效。

## 手机加载性能（2026-12-15）
- 实测（手机，v0.21.2）：一个什么都不算的请求往返 3.0s，主线程最长卡顿 0.5s。瓶颈是手机到主机的连接延迟，不是数据量或手机计算。
- 已做：读取改并行（活动会话、全部会话、workspace、项目清单、暂存目录同时发出，每页 200，服务端上限 200）；缓存上次完整列表（device 设置 session-cache，写入间隔 ≥20s）；读取不被状态变化打断、重载间隔 ≥3s；项目清单和暂存目录只取一次；用字段指纹代替整份序列化比较。
- 结果：关闭 App 重开后，会话列表出现的速度与 App 自带控件（插件、使用情况）几乎一样；后台刷新的 3s 不再可见。
- 首次安装无缓存时：先显示活动会话，计数在全部到齐后才显示，顶部提示“正在加载更多会话…”。
- 未做（优先级低，只影响首次安装的那一次）：首屏直接用 App 已同步的活动会话（零请求）。
- 排查工具：设置 → 外观 → 显示加载耗时（默认关）。
