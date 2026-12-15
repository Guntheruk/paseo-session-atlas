import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { HOVER_ALPHA, SELECTED_ALPHA, tint } from "../model/tint.ts";
import { notProjectNames, renamedProjects, ruleCount, type Rules } from "../model/rules.ts";

type Theme = PluginSidebarViewProps["theme"];

export function MenuRow({
  label,
  icon,
  theme,
  onPress,
  checked = false,
  danger = false,
  disabled = false,
}: {
  label: string;
  icon: string;
  theme: Theme;
  onPress: () => void;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  const color = danger ? theme.colors.statusDanger : theme.colors.foreground;
  const [hovered, setHovered] = useState(false);
  const shade = checked
    ? tint(theme.colors.foreground, SELECTED_ALPHA, theme.colors.surface2)
    : hovered && !disabled
      ? tint(theme.colors.foreground, HOVER_ALPHA, theme.colors.surface2)
      : undefined;
  return (
    <Pressable
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        minHeight: 36,
        paddingHorizontal: 10,
        borderRadius: 6,
        opacity: disabled ? 0.5 : 1,
        backgroundColor: shade,
      }}
    >
      <Icon name={icon} size={15} color={danger ? color : theme.colors.foregroundMuted} />
      <Text numberOfLines={1} style={{ flex: 1, color, fontSize: 13 }}>
        {label}
      </Text>
      {checked ? <Icon name="Check" size={15} color={theme.colors.accent} /> : null}
    </Pressable>
  );
}

/** A faint line between the areas of a menu. */
export function Divider({ theme }: { theme: Theme }) {
  return <View style={{ height: 1, backgroundColor: theme.colors.border, opacity: 0.4, marginHorizontal: 6 }} />;
}

export function MenuSection({ title, theme, children }: { title: string; theme: Theme; children: ReactNode }) {
  return (
    <View style={{ gap: 2 }}>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10, paddingTop: 6 }}>{title}</Text>
      {children}
    </View>
  );
}

function MenuHint({ text, theme }: { text: string; theme: Theme }) {
  return <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11, paddingHorizontal: 10, paddingVertical: 2 }}>{text}</Text>;
}

function AddField({
  placeholder,
  button,
  theme,
  onSubmit,
}: {
  placeholder: string;
  button: string;
  theme: Theme;
  /** Returns an error to show, or null once the value was accepted. */
  onSubmit: (text: string) => Promise<string | null> | string | null;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const result = await onSubmit(text);
    setError(result);
    if (!result) setText("");
  };
  return (
    <View style={{ paddingHorizontal: 10, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <TextInput
          value={text}
          onChangeText={(v) => {
            setText(v);
            setError(null);
          }}
          onSubmitEditing={() => void submit()}
          placeholder={placeholder}
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{ flex: 1, fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: error ? theme.colors.statusDanger : theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 6 }}
        />
        <Pressable accessibilityRole="button" onPress={() => void submit()} style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: theme.colors.border }}>
          <Text style={{ fontSize: 13, color: theme.colors.foreground }}>{button}</Text>
        </Pressable>
      </View>
      {error ? <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>{error}</Text> : null}
    </View>
  );
}

/** The rename page of a menu: one text field, Cancel and Rename; a refusal stays on the page as a message. */
function RenameForm({ theme, title, hint, initial, onSubmit, onBack, onDone }: {
  theme: Theme;
  title: string;
  hint: string;
  initial: string;
  /** Returns the reason it failed, or null once the new name is in place. */
  onSubmit: (typed: string) => Promise<string | null>;
  onBack: () => void;
  onDone: () => void;
}) {
  const [typed, setTyped] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const submit = async () => {
    if (saving) return;
    setSaving(true);
    const result = await onSubmit(typed);
    setSaving(false);
    if (result) setError(result);
    else onDone();
  };
  return (
    <>
      <MenuRow label="返回" icon="ChevronLeft" theme={theme} onPress={onBack} />
      <MenuSection title={title} theme={theme}>
        <MenuHint text={hint} theme={theme} />
      </MenuSection>
      <View style={{ paddingHorizontal: 10, gap: 6 }}>
        <TextInput
          autoFocus
          selectTextOnFocus
          value={typed}
          onChangeText={(v) => {
            setTyped(v);
            setError(null);
          }}
          onSubmitEditing={() => void submit()}
          placeholder="名称"
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{ fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: error ? theme.colors.statusDanger : theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 8 }}
        />
        {error ? <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>{error}</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Pressable accessibilityRole="button" onPress={onBack} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: theme.colors.border }}>
            <Text style={{ fontSize: 13, color: theme.colors.foreground }}>取消</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => void submit()} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: saving ? 0.6 : 1 }}>
            <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{saving ? "正在重命名…" : "重命名"}</Text>
          </Pressable>
        </View>
      </View>
    </>
  );
}

export interface ProjectMenuProps {
  name: string;
  theme: Theme;
  /** Pinned, hidden or marked "not a project": the toggles' current state. */
  pinned: boolean;
  hidden: boolean;
  notProject: boolean;
  /** System groups (no project, other) can only be pinned or hidden. */
  system: boolean;
  aliases: readonly string[];
  roots: readonly string[];
  mergeOptions: readonly string[];
  onClose: () => void;
  onTogglePin: () => void;
  onToggleHide: () => void;
  onToggleNotProject: () => void;
  /** Returns the reason it failed, or null once the new name is in place. */
  onRename: (typed: string) => Promise<string | null>;
  onAddAlias: (text: string) => Promise<string | null> | string | null;
  onRemoveAlias: (alias: string) => void;
  onAddRoot: (text: string) => Promise<string | null> | string | null;
  onRemoveRoot: (path: string) => void;
  onMerge: (into: string) => void;
}

export function ProjectMenu(props: ProjectMenuProps) {
  const { name, theme } = props;
  const [view, setView] = useState<"root" | "aliases" | "roots" | "rename">("root");
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);
  const close = () => props.onClose();
  const done = (action: () => void) => () => {
    action();
    close();
  };
  return (
    <Modal title={name} open onOpenChange={(next) => (next ? undefined : close())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        {view === "rename" ? (
          <RenameForm
            theme={theme}
            title="重命名项目"
            hint="只改侧边栏里的项目名，收藏、隐藏和手动顺序会跟着走；不改动 Paseo 的项目和 Codex 里的项目。"
            initial={name}
            onSubmit={props.onRename}
            onBack={() => setView("root")}
            onDone={close}
          />
        ) : view === "root" ? (
          <>
            <MenuSection title="状态" theme={theme}>
              <MenuRow label="收藏" icon="Pin" checked={props.pinned} theme={theme} onPress={done(props.onTogglePin)} />
              <MenuRow label="隐藏" icon="EyeOff" checked={props.hidden} theme={theme} onPress={done(props.onToggleHide)} />
              {props.system ? null : (
                <MenuRow label="不是项目（会话归入无项目）" icon="Ban" checked={props.notProject} theme={theme} onPress={done(props.onToggleNotProject)} />
              )}
            </MenuSection>
            {props.system ? null : <Divider theme={theme} />}
            {props.system ? (
              <MenuHint text="这是系统分组，收容没有归属的会话，只能收藏或隐藏。要给会话找归属，可用会话菜单里的“移动到项目”。" theme={theme} />
            ) : (
              <>
                <MenuSection title="编辑" theme={theme}>
                  <MenuRow label="重命名" icon="Pencil" theme={theme} onPress={() => setView("rename")} />
                  <MenuRow label={props.aliases.length ? `别名（${props.aliases.length}）` : "别名"} icon="Tag" theme={theme} onPress={() => setView("aliases")} />
                  <MenuRow label={props.roots.length ? `目录（${props.roots.length}）` : "目录"} icon="FolderPlus" theme={theme} onPress={() => setView("roots")} />
                </MenuSection>
                {props.mergeOptions.length ? <Divider theme={theme} /> : null}
                {props.mergeOptions.length ? (
                  <MenuSection title="合并到" theme={theme}>
                    {props.mergeOptions.map((option) => (
                      <MenuRow key={option} label={option} icon="GitMerge" checked={mergeTarget === option} theme={theme} onPress={() => setMergeTarget(mergeTarget === option ? null : option)} />
                    ))}
                    {mergeTarget ? (
                      <>
                        <MenuHint text={`把「${name}」并入「${mergeTarget}」：会话、别名、目录都归入目标。之后可用别名拆回，不丢数据。`} theme={theme} />
                        <MenuRow label={`确认合并到「${mergeTarget}」`} icon="Check" danger theme={theme} onPress={done(() => props.onMerge(mergeTarget))} />
                      </>
                    ) : null}
                  </MenuSection>
                ) : null}
              </>
            )}
          </>
        ) : view === "aliases" ? (
          <>
            <MenuRow label="返回" icon="ChevronLeft" theme={theme} onPress={() => setView("root")} />
            <MenuSection title="别名" theme={theme}>
              <MenuHint text="来源里出现这个名称的会话会归入本项目。匹配时忽略大小写和 - _。" theme={theme} />
              {props.aliases.map((alias) => (
                <MenuRow key={alias} label={`移除「${alias}」`} icon="X" theme={theme} onPress={() => props.onRemoveAlias(alias)} />
              ))}
            </MenuSection>
            <AddField placeholder="添加别名，如 pt_two" button="添加" theme={theme} onSubmit={props.onAddAlias} />
          </>
        ) : (
          <>
            <MenuRow label="返回" icon="ChevronLeft" theme={theme} onPress={() => setView("root")} />
            <MenuSection title="目录" theme={theme}>
              <MenuHint text="这个目录及其子目录下的会话归入本项目，取最长匹配。" theme={theme} />
              {props.roots.map((path) => (
                <MenuRow key={path} label={`移除 ${path}`} icon="X" theme={theme} onPress={() => props.onRemoveRoot(path)} />
              ))}
            </MenuSection>
            <AddField placeholder="添加目录，如 /Users/你/项目" button="添加" theme={theme} onSubmit={props.onAddRoot} />
          </>
        )}
      </Modal.Content>
    </Modal>
  );
}

export interface SessionMenuProps {
  title: string;
  providerSessionId: string;
  theme: Theme;
  currentProject: string;
  projects: readonly string[];
  moved: boolean;
  pinned: boolean;
  hidden: boolean;
  /** The session's project is hidden, so it cannot be unhidden on its own. */
  projectHidden: boolean;
  currentTitle: string;
  onClose: () => void;
  /** Returns the reason it failed, or null once the new title is in place. */
  onRename: (typed: string) => Promise<string | null>;
  onMove: (project: string) => void;
  onClearMove: () => void;
  onTogglePin: () => void;
  onToggleHide: () => void;
}

export function SessionMenu(props: SessionMenuProps) {
  const { theme } = props;
  const toast = useToast();
  const [more, setMore] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const close = () => props.onClose();
  const done = (action: () => void) => () => {
    action();
    close();
  };
  const copy = (text: string, what: string) => () => {
    close();
    copyText(text).then(
      () => toast.show(`已复制${what}`),
      (e: unknown) => toast.error(`复制失败：${e instanceof Error ? e.message : String(e)}`),
    );
  };
  const shown = more ? props.projects : props.projects.slice(0, 8);
  return (
    <Modal title={props.title} open onOpenChange={(next) => (next ? undefined : close())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        {renaming ? (
          <RenameForm
            theme={theme}
            title="重命名会话"
            hint="会同时改 Paseo 里的标题和 agent 自己的会话名（目前支持 Codex、opencode、Claude Code）。"
            initial={props.currentTitle}
            onSubmit={props.onRename}
            onBack={() => setRenaming(false)}
            onDone={close}
          />
        ) : (
        <>
        <MenuSection title="操作" theme={theme}>
          <MenuRow label="重命名" icon="Pencil" theme={theme} onPress={() => setRenaming(true)} />
          <MenuRow label="收藏" icon="Pin" checked={props.pinned} disabled={props.hidden} theme={theme} onPress={done(props.onTogglePin)} />
          <MenuRow label="隐藏" icon="EyeOff" checked={props.hidden} disabled={props.projectHidden && props.hidden} theme={theme} onPress={done(props.onToggleHide)} />
          {props.projectHidden && props.hidden ? <MenuHint text="它所在的项目被隐藏了，请先取消隐藏整个项目。" theme={theme} /> : null}
        </MenuSection>
        <Divider theme={theme} />
        <MenuSection title="复制" theme={theme}>
          <MenuRow label="标题" icon="Copy" theme={theme} onPress={copy(props.title, "标题")} />
          <MenuRow label="会话 ID" icon="Copy" disabled={!props.providerSessionId} theme={theme} onPress={copy(props.providerSessionId, "会话 ID")} />
        </MenuSection>
        <Divider theme={theme} />
        <MenuSection title="移动到项目" theme={theme}>
          {shown.map((project) => (
            <MenuRow key={project} label={project} icon="Folder" checked={project === props.currentProject} theme={theme} onPress={done(() => props.onMove(project))} />
          ))}
          {props.projects.length > 8 ? (
            <MenuRow label={more ? "收起" : `显示全部 ${props.projects.length} 个项目`} icon={more ? "ChevronUp" : "ChevronDown"} theme={theme} onPress={() => setMore((v) => !v)} />
          ) : null}
          {props.moved ? <MenuRow label="恢复自动归属" icon="Undo2" theme={theme} onPress={done(props.onClearMove)} /> : null}
          <MenuHint text="只改侧边栏里的分组，不改动会话的工作目录，也不改 Codex 里的项目。" theme={theme} />
        </MenuSection>
        </>
        )}
      </Modal.Content>
    </Modal>
  );
}

export interface RulesMenuProps {
  theme: Theme;
  rules: Rules;
  /** Every session that exists, by id, so a move can be shown by its title and dead ones spotted. */
  titles: ReadonlyMap<string, string>;
  onClose: () => void;
  onRestoreNotProject: (name: string) => void;
  onRestoreName: (base: string) => void;
  onClearMove: (id: string) => void;
  onRemoveAlias: (alias: string) => void;
  onRemoveRoot: (path: string) => void;
  onPrune: () => void;
}

/** Everything the user has changed by hand, each with the one tap that undoes it. */
export function RulesMenu(props: RulesMenuProps) {
  const { theme, rules } = props;
  const shown = (base: string) => rules.renames[base] ?? base;
  const moves = Object.entries(rules.moves);
  const dead = moves.filter(([id]) => !props.titles.has(id));
  const live = moves.filter(([id]) => props.titles.has(id));
  const aliases = Object.entries(rules.aliases);
  const notProjects = notProjectNames(rules);
  const renames = renamedProjects(rules);
  const sections: React.ReactNode[] = [];
  const add = (node: React.ReactNode) => {
    if (sections.length) sections.push(<Divider key={`d${sections.length}`} theme={theme} />);
    sections.push(node);
  };
  if (notProjects.length) {
    add(
      <MenuSection key="np" title={`不是项目（${notProjects.length}）`} theme={theme}>
        {notProjects.map((name) => (
          <MenuRow key={name} label={`恢复为项目：${name}`} icon="Undo2" theme={theme} onPress={() => props.onRestoreNotProject(name)} />
        ))}
      </MenuSection>,
    );
  }
  if (renames.length) {
    add(
      <MenuSection key="rn" title={`改过名的项目（${renames.length}）`} theme={theme}>
        {renames.map(([base, name]) => (
          <MenuRow key={base} label={`${name}  ← 原名 ${base}`} icon="Undo2" theme={theme} onPress={() => props.onRestoreName(base)} />
        ))}
      </MenuSection>,
    );
  }
  if (live.length || dead.length) {
    add(
      <MenuSection key="mv" title={`手动移动的会话（${moves.length}）`} theme={theme}>
        {live.map(([id, base]) => (
          <MenuRow key={id} label={`${props.titles.get(id)} → ${shown(base)}`} icon="Undo2" theme={theme} onPress={() => props.onClearMove(id)} />
        ))}
        {dead.length ? <MenuRow label={`清理 ${dead.length} 条已不存在的会话的记录`} icon="Trash2" danger theme={theme} onPress={props.onPrune} /> : null}
        <MenuHint text="点一行恢复该会话的自动归属。" theme={theme} />
      </MenuSection>,
    );
  }
  if (aliases.length) {
    add(
      <MenuSection key="al" title={`别名（${aliases.length}）`} theme={theme}>
        {aliases.map(([alias, base]) => (
          <MenuRow key={alias} label={`${alias} → ${shown(base)}`} icon="X" theme={theme} onPress={() => props.onRemoveAlias(alias)} />
        ))}
      </MenuSection>,
    );
  }
  if (rules.roots.length) {
    add(
      <MenuSection key="rt" title={`目录（${rules.roots.length}）`} theme={theme}>
        {rules.roots.map((r) => (
          <MenuRow key={r.path} label={`${r.path} → ${shown(r.name)}`} icon="X" theme={theme} onPress={() => props.onRemoveRoot(r.path)} />
        ))}
      </MenuSection>,
    );
  }
  return (
    <Modal title={`整理规则（${ruleCount(rules)}）`} open onOpenChange={(next) => (next ? undefined : props.onClose())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        {sections.length ? sections : <MenuHint text="还没有任何整理规则。在项目或会话的 ⋯ 菜单里做的改名、合并、别名、目录、移动，都会列在这里，可以随时撤销。" theme={theme} />}
      </Modal.Content>
    </Modal>
  );
}

export interface NewSessionMenuProps {
  project: string;
  theme: Theme;
  /** The agents that can be started on this host. */
  providers: readonly string[];
  initialProvider: string;
  onClose: () => void;
  /** Returns the reason it failed, or null once the session exists. */
  onCreate: (provider: string, message: string) => Promise<string | null>;
  onOpenWorkspace: () => void;
}

export function NewSessionMenu(props: NewSessionMenuProps) {
  const { theme } = props;
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const provider = picked ?? (props.providers.includes(props.initialProvider) ? props.initialProvider : (props.providers[0] ?? ""));
  const name = props.project === "(无项目)" ? "暂存目录" : props.project;
  const create = async () => {
    if (saving || !provider) return;
    setSaving(true);
    const result = await props.onCreate(provider, text);
    setSaving(false);
    if (result) setError(result);
    else props.onClose();
  };
  return (
    <Modal title={`在「${name}」新建会话`} open onOpenChange={(next) => (next ? undefined : props.onClose())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        <MenuSection title="agent" theme={theme}>
          {props.providers.length ? (
            props.providers.map((p) => <MenuRow key={p} label={p} icon="Bot" checked={p === provider} theme={theme} onPress={() => setPicked(p)} />)
          ) : (
            <MenuHint text="正在读取可用的 agent…" theme={theme} />
          )}
        </MenuSection>
        <Divider theme={theme} />
        <MenuSection title="第一条消息（可留空）" theme={theme}>
          <View style={{ paddingHorizontal: 10, gap: 6 }}>
            <TextInput
              multiline
              numberOfLines={4}
              value={text}
              onChangeText={(v) => {
                setText(v);
                setError(null);
              }}
              placeholder="想让 agent 做什么？"
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{ fontSize: 13, color: theme.colors.foreground, minHeight: 80, textAlignVertical: "top", borderWidth: 1, borderColor: error ? theme.colors.statusDanger : theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 8 }}
            />
            {error ? <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>{error}</Text> : null}
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <Pressable accessibilityRole="button" disabled={saving || !provider} onPress={() => void create()} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: saving || !provider ? 0.6 : 1 }}>
                <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{saving ? "正在创建…" : "创建会话"}</Text>
              </Pressable>
            </View>
          </View>
        </MenuSection>
        <Divider theme={theme} />
        <MenuRow label="只打开默认 workspace" icon="Layers" theme={theme} onPress={() => { props.onClose(); props.onOpenWorkspace(); }} />
        <MenuHint text="会话会放进该项目的默认 workspace（目录里没有就先创建），并自动归入这个项目。" theme={theme} />
      </Modal.Content>
    </Modal>
  );
}
