import { useState, type ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon, Modal, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { HOVER_ALPHA, SELECTED_ALPHA, tint } from "../model/tint.ts";
import { NO_PROJECT } from "../model/model.ts";
import { notProjectNames, renamedProjects, ruleCount, type Rules } from "../model/rules.ts";
import { displayGroup, useT } from "../i18n.ts";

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
  const { t } = useT();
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
      <MenuRow label={t("menus.back")} icon="ChevronLeft" theme={theme} onPress={onBack} />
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
          placeholder={t("menus.namePlaceholder")}
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{ fontSize: 13, color: theme.colors.foreground, borderWidth: 1, borderColor: error ? theme.colors.statusDanger : theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 8 }}
        />
        {error ? <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>{error}</Text> : null}
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Pressable accessibilityRole="button" onPress={onBack} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, borderWidth: 1, borderColor: theme.colors.border }}>
            <Text style={{ fontSize: 13, color: theme.colors.foreground }}>{t("common.cancel")}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => void submit()} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: saving ? 0.6 : 1 }}>
            <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{saving ? t("menus.renaming") : t("menus.rename")}</Text>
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
  const { t } = useT();
  const { name, theme } = props;
  const shownName = displayGroup(name, t);
  const [view, setView] = useState<"root" | "aliases" | "roots" | "rename">("root");
  const [mergeTarget, setMergeTarget] = useState<string | null>(null);
  const close = () => props.onClose();
  const done = (action: () => void) => () => {
    action();
    close();
  };
  return (
    <Modal title={shownName} open onOpenChange={(next) => (next ? undefined : close())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        {view === "rename" ? (
          <RenameForm
            theme={theme}
            title={t("menus.renameProjectTitle")}
            hint={t("menus.renameProjectHint")}
            initial={name}
            onSubmit={props.onRename}
            onBack={() => setView("root")}
            onDone={close}
          />
        ) : view === "root" ? (
          <>
            <MenuSection title={t("menus.statusSection")} theme={theme}>
              <MenuRow label={t("menus.pin")} icon="Pin" checked={props.pinned} theme={theme} onPress={done(props.onTogglePin)} />
              <MenuRow label={t("menus.hide")} icon="EyeOff" checked={props.hidden} theme={theme} onPress={done(props.onToggleHide)} />
              {props.system ? null : (
                <MenuRow label={t("menus.notProject")} icon="Ban" checked={props.notProject} theme={theme} onPress={done(props.onToggleNotProject)} />
              )}
            </MenuSection>
            {props.system ? null : <Divider theme={theme} />}
            {props.system ? (
              <MenuHint text={t("menus.systemGroupHint")} theme={theme} />
            ) : (
              <>
                <MenuSection title={t("menus.editSection")} theme={theme}>
                  <MenuRow label={t("menus.rename")} icon="Pencil" theme={theme} onPress={() => setView("rename")} />
                  <MenuRow label={props.aliases.length ? t("menus.aliasesCount", { count: props.aliases.length }) : t("menus.aliases")} icon="Tag" theme={theme} onPress={() => setView("aliases")} />
                  <MenuRow label={props.roots.length ? t("menus.rootsCount", { count: props.roots.length }) : t("menus.roots")} icon="FolderPlus" theme={theme} onPress={() => setView("roots")} />
                </MenuSection>
                {props.mergeOptions.length ? <Divider theme={theme} /> : null}
                {props.mergeOptions.length ? (
                  <MenuSection title={t("menus.mergeSection")} theme={theme}>
                    {props.mergeOptions.map((option) => (
                      <MenuRow key={option} label={displayGroup(option, t)} icon="GitMerge" checked={mergeTarget === option} theme={theme} onPress={() => setMergeTarget(mergeTarget === option ? null : option)} />
                    ))}
                    {mergeTarget ? (
                      <>
                        <MenuHint text={t("menus.mergeHint", { from: shownName, into: displayGroup(mergeTarget, t) })} theme={theme} />
                        <MenuRow label={t("menus.confirmMerge", { into: displayGroup(mergeTarget, t) })} icon="Check" danger theme={theme} onPress={done(() => props.onMerge(mergeTarget))} />
                      </>
                    ) : null}
                  </MenuSection>
                ) : null}
              </>
            )}
          </>
        ) : view === "aliases" ? (
          <>
            <MenuRow label={t("menus.back")} icon="ChevronLeft" theme={theme} onPress={() => setView("root")} />
            <MenuSection title={t("menus.aliases")} theme={theme}>
              <MenuHint text={t("menus.aliasesHint")} theme={theme} />
              {props.aliases.map((alias) => (
                <MenuRow key={alias} label={t("menus.removeAlias", { alias })} icon="X" theme={theme} onPress={() => props.onRemoveAlias(alias)} />
              ))}
            </MenuSection>
            <AddField placeholder={t("menus.aliasPlaceholder")} button={t("menus.add")} theme={theme} onSubmit={props.onAddAlias} />
          </>
        ) : (
          <>
            <MenuRow label={t("menus.back")} icon="ChevronLeft" theme={theme} onPress={() => setView("root")} />
            <MenuSection title={t("menus.roots")} theme={theme}>
              <MenuHint text={t("menus.rootsHint")} theme={theme} />
              {props.roots.map((path) => (
                <MenuRow key={path} label={t("menus.removeRoot", { path })} icon="X" theme={theme} onPress={() => props.onRemoveRoot(path)} />
              ))}
            </MenuSection>
            <AddField placeholder={t("menus.rootPlaceholder")} button={t("menus.add")} theme={theme} onSubmit={props.onAddRoot} />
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
  canColdArchive?: boolean;
  running?: boolean;
  onColdArchive?: () => Promise<string | null>;
}

export function SessionMenu(props: SessionMenuProps) {
  const { t } = useT();
  const { theme } = props;
  const toast = useToast();
  const [more, setMore] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmCold, setConfirmCold] = useState(false);
  const [coldBusy, setColdBusy] = useState(false);
  const close = () => props.onClose();
  const done = (action: () => void) => () => {
    action();
    close();
  };
  const copy = (text: string, what: string) => () => {
    close();
    copyText(text).then(
      () => toast.show(t("menus.copied", { what })),
      (e: unknown) => toast.error(t("menus.copyFailed", { error: e instanceof Error ? e.message : String(e) })),
    );
  };
  const shown = more ? props.projects : props.projects.slice(0, 8);
  return (
    <Modal title={props.title} open onOpenChange={(next) => (next ? undefined : close())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        {renaming ? (
          <RenameForm
            theme={theme}
            title={t("menus.renameSessionTitle")}
            hint={t("menus.renameSessionHint")}
            initial={props.currentTitle}
            onSubmit={props.onRename}
            onBack={() => setRenaming(false)}
            onDone={close}
          />
        ) : (
        <>
        <View style={{ paddingHorizontal: 10, paddingVertical: 4 }}>
          <Text selectable style={{ color: theme.colors.foreground, fontSize: 13, lineHeight: 19, fontWeight: "600" }}>
            {props.title}
          </Text>
        </View>
        <Divider theme={theme} />
        <MenuSection title={t("menus.actionsSection")} theme={theme}>
          <MenuRow label={t("menus.rename")} icon="Pencil" theme={theme} onPress={() => setRenaming(true)} />
          <MenuRow label={t("menus.pin")} icon="Pin" checked={props.pinned} disabled={props.hidden} theme={theme} onPress={done(props.onTogglePin)} />
          <MenuRow label={t("menus.hide")} icon="EyeOff" checked={props.hidden} disabled={props.projectHidden && props.hidden} theme={theme} onPress={done(props.onToggleHide)} />
          {props.canColdArchive && props.onColdArchive ? (
            <>
              <MenuRow
                label={
                  coldBusy
                    ? t("menus.coldArchiving")
                    : confirmCold
                      ? t("menus.coldArchiveConfirm")
                      : t("menus.coldArchive")
                }
                icon="Archive"
                disabled={Boolean(props.running) || coldBusy}
                theme={theme}
                onPress={() => {
                  if (!confirmCold) {
                    setConfirmCold(true);
                    return;
                  }
                  setColdBusy(true);
                  void props.onColdArchive!()
                    .then((err) => {
                      if (err) toast.error(err);
                      else close();
                    })
                    .finally(() => {
                      setColdBusy(false);
                      setConfirmCold(false);
                    });
                }}
              />
              <MenuHint text={props.running ? t("menus.coldArchiveRunningHint") : t("menus.coldArchiveHint")} theme={theme} />
            </>
          ) : null}
          {props.projectHidden && props.hidden ? <MenuHint text={t("menus.projectHiddenHint")} theme={theme} /> : null}
        </MenuSection>
        <Divider theme={theme} />
        <MenuSection title={t("menus.copySection")} theme={theme}>
          <MenuRow label={t("menus.copyTitle")} icon="Copy" theme={theme} onPress={copy(props.title, t("menus.copyTitle"))} />
          <MenuRow label={t("menus.copySessionId")} icon="Copy" disabled={!props.providerSessionId} theme={theme} onPress={copy(props.providerSessionId, t("menus.copySessionId"))} />
        </MenuSection>
        <Divider theme={theme} />
        <MenuSection title={t("menus.moveSection")} theme={theme}>
          {shown.map((project) => (
            <MenuRow key={project} label={displayGroup(project, t)} icon="Folder" checked={project === props.currentProject} theme={theme} onPress={done(() => props.onMove(project))} />
          ))}
          {props.projects.length > 8 ? (
            <MenuRow label={more ? t("menus.collapseProjects") : t("menus.showAllProjects", { count: props.projects.length })} icon={more ? "ChevronUp" : "ChevronDown"} theme={theme} onPress={() => setMore((v) => !v)} />
          ) : null}
          {props.moved ? <MenuRow label={t("menus.clearMove")} icon="Undo2" theme={theme} onPress={done(props.onClearMove)} /> : null}
          <MenuHint text={t("menus.moveHint")} theme={theme} />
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
  const { t } = useT();
  const { theme, rules } = props;
  const shown = (base: string) => displayGroup(rules.renames[base] ?? base, t);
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
      <MenuSection key="np" title={t("menus.rulesNotProjectSection", { count: notProjects.length })} theme={theme}>
        {notProjects.map((name) => (
          <MenuRow key={name} label={t("menus.rulesRestoreProject", { name })} icon="Undo2" theme={theme} onPress={() => props.onRestoreNotProject(name)} />
        ))}
      </MenuSection>,
    );
  }
  if (renames.length) {
    add(
      <MenuSection key="rn" title={t("menus.rulesRenamesSection", { count: renames.length })} theme={theme}>
        {renames.map(([base, name]) => (
          <MenuRow key={base} label={t("menus.rulesRenameItem", { name, base })} icon="Undo2" theme={theme} onPress={() => props.onRestoreName(base)} />
        ))}
      </MenuSection>,
    );
  }
  if (live.length || dead.length) {
    add(
      <MenuSection key="mv" title={t("menus.rulesMovesSection", { count: moves.length })} theme={theme}>
        {live.map(([id, base]) => (
          <MenuRow key={id} label={`${props.titles.get(id)} → ${shown(base)}`} icon="Undo2" theme={theme} onPress={() => props.onClearMove(id)} />
        ))}
        {dead.length ? <MenuRow label={t("menus.rulesPruneMoves", { count: dead.length })} icon="Trash2" danger theme={theme} onPress={props.onPrune} /> : null}
        <MenuHint text={t("menus.rulesMovesHint")} theme={theme} />
      </MenuSection>,
    );
  }
  if (aliases.length) {
    add(
      <MenuSection key="al" title={t("menus.rulesAliasesSection", { count: aliases.length })} theme={theme}>
        {aliases.map(([alias, base]) => (
          <MenuRow key={alias} label={`${alias} → ${shown(base)}`} icon="X" theme={theme} onPress={() => props.onRemoveAlias(alias)} />
        ))}
      </MenuSection>,
    );
  }
  if (rules.roots.length) {
    add(
      <MenuSection key="rt" title={t("menus.rulesRootsSection", { count: rules.roots.length })} theme={theme}>
        {rules.roots.map((r) => (
          <MenuRow key={r.path} label={`${r.path} → ${shown(r.name)}`} icon="X" theme={theme} onPress={() => props.onRemoveRoot(r.path)} />
        ))}
      </MenuSection>,
    );
  }
  return (
    <Modal title={t("menus.rulesTitle", { count: ruleCount(rules) })} open onOpenChange={(next) => (next ? undefined : props.onClose())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        {sections.length ? sections : <MenuHint text={t("menus.rulesEmpty")} theme={theme} />}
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
  const { t } = useT();
  const { theme } = props;
  const [picked, setPicked] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const provider = picked ?? (props.providers.includes(props.initialProvider) ? props.initialProvider : (props.providers[0] ?? ""));
  const name = props.project === NO_PROJECT ? t("menus.scratchDirLabel") : displayGroup(props.project, t);
  const create = async () => {
    if (saving || !provider) return;
    setSaving(true);
    const result = await props.onCreate(provider, text);
    setSaving(false);
    if (result) setError(result);
    else props.onClose();
  };
  return (
    <Modal title={t("menus.newSessionTitle", { name })} open onOpenChange={(next) => (next ? undefined : props.onClose())}>
      <Modal.Content contentContainerStyle={{ padding: 8, gap: 8 }}>
        <MenuSection title={t("menus.agentSection")} theme={theme}>
          {props.providers.length ? (
            props.providers.map((p) => <MenuRow key={p} label={p} icon="Bot" checked={p === provider} theme={theme} onPress={() => setPicked(p)} />)
          ) : (
            <MenuHint text={t("menus.loadingAgents")} theme={theme} />
          )}
        </MenuSection>
        <Divider theme={theme} />
        <MenuSection title={t("menus.firstMessageSection")} theme={theme}>
          <View style={{ paddingHorizontal: 10, gap: 6 }}>
            <TextInput
              multiline
              numberOfLines={4}
              value={text}
              onChangeText={(v) => {
                setText(v);
                setError(null);
              }}
              placeholder={t("menus.firstMessagePlaceholder")}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={{ fontSize: 13, color: theme.colors.foreground, minHeight: 80, textAlignVertical: "top", borderWidth: 1, borderColor: error ? theme.colors.statusDanger : theme.colors.border, borderRadius: 6, paddingHorizontal: 8, paddingVertical: 8 }}
            />
            {error ? <Text style={{ fontSize: 11, color: theme.colors.statusDanger }}>{error}</Text> : null}
            <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
              <Pressable accessibilityRole="button" disabled={saving || !provider} onPress={() => void create()} style={{ paddingHorizontal: 12, paddingVertical: 7, borderRadius: 6, backgroundColor: theme.colors.accent, opacity: saving || !provider ? 0.6 : 1 }}>
                <Text style={{ fontSize: 13, color: theme.colors.accentForeground }}>{saving ? t("menus.creating") : t("menus.createSession")}</Text>
              </Pressable>
            </View>
          </View>
        </MenuSection>
        <Divider theme={theme} />
        <MenuRow label={t("menus.openDefaultWorkspace")} icon="Layers" theme={theme} onPress={() => { props.onClose(); props.onOpenWorkspace(); }} />
        <MenuHint text={t("menus.newSessionHint")} theme={theme} />
      </Modal.Content>
    </Modal>
  );
}
