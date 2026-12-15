import { useCallback, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { preferences, type SidebarSettings } from "../../shared/preferences.ts";
import { SELECTED_ALPHA, tint } from "../model/tint.ts";
import {
  DEFAULT_APPEARANCE,
  MAX_GAP,
  MAX_SIZE,
  MIN_SIZE,
  clampGap,
  clampSize,
  rowHeight,
  lineHeightFor,
  parseColor,
  resolveStyles,
  type TitleStyle,
} from "../model/appearance.ts";

type Level = "zone" | "project" | "session";

const LEVELS: { level: Level; title: string; sample: string }[] = [
  { level: "zone", title: "区域标题", sample: "置顶 · 项目 · 已隐藏" },
  { level: "project", title: "项目标题", sample: "环境配置" },
  { level: "session", title: "会话标题", sample: "排查 Clash Verge 对打印机访问的影响" },
];

const FIELDS: Record<Level, { size: keyof SidebarSettings; color: keyof SidebarSettings; gap: keyof SidebarSettings }> = {
  zone: { size: "zoneSize", color: "zoneColor", gap: "zoneGap" },
  project: { size: "projectSize", color: "projectColor", gap: "projectGap" },
  session: { size: "sessionSize", color: "sessionColor", gap: "sessionGap" },
};

const GAP_OPTIONS = Array.from({ length: MAX_GAP + 1 }, (_, i) => ({ label: `${i}`, value: `${i}` }));

const SIZE_OPTIONS = Array.from({ length: MAX_SIZE - MIN_SIZE + 1 }, (_, i) => {
  const n = MIN_SIZE + i;
  return { label: `${n}`, value: `${n}` };
});

const PRESETS = [
  { label: "默认（跟随主题）", value: "" },
  { label: "深灰 #4B5563", value: "#4B5563" },
  { label: "中灰 #6B7280", value: "#6B7280" },
  { label: "黑色 #111111", value: "#111111" },
  { label: "蓝色 #2563EB", value: "#2563EB" },
  { label: "绿色 #16A34A", value: "#16A34A" },
  { label: "红色 #DC2626", value: "#DC2626" },
];

export function StyleSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(preferences);
  const latest = useRef(settings);
  latest.current = settings;
  const [errors, setErrors] = useState<Partial<Record<Level, string>>>({});
  const [inputKeys, setInputKeys] = useState<Record<Level, number>>({ zone: 0, project: 0, session: 0 });

  const save = useCallback((change: Partial<SidebarSettings>) => {
    const s = latest.current;
    if (s.status !== "ready") return;
    void s.save({ ...s.values, ...change }, s.revision);
  }, []);
  const remountInput = (level: Level) => setInputKeys((k) => ({ ...k, [level]: k[level] + 1 }));

  const values = settings.status === "ready" ? settings.values : null;
  const styles = useMemo(
    () => resolveStyles(values ?? DEFAULT_APPEARANCE, theme.colors),
    [values, theme.colors],
  );

  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>加载中…</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="外观">
        <SettingsCard>
          <SettingsAction label="设置无法读取" hint={settings.error} actionLabel="重新加载" onPress={settings.reload} />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const current = settings.values;

  return (
    <View>
      <SettingsSection title="显示">
        <SettingsCard>
          <SettingsSwitch
            label="按 workspace 分层"
            hint="在项目下再按 workspace 分一级，每组前显示 workspace 名。默认关闭。开启后该设备上不能手动拖动会话排序，请用名称或智能体活动排序。置顶区不分层。"
            value={current.showWorkspaces}
            onValueChange={(showWorkspaces) => save({ showWorkspaces })}
          />
          <SettingsSwitch
            label="显示加载耗时"
            hint="在列表顶部用一行小字显示每一步加载用了多久，用来排查慢在哪里。默认关闭。"
            value={current.showTimings}
            onValueChange={(showTimings) => save({ showTimings })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="整体预览">
        <SettingsCard>
          <SettingsRow label="效果" hint="改动下面的设置时，这里同步变化">
            <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingVertical: 4 }}>
              <View style={{ height: rowHeight(styles.zone), flexDirection: "row", alignItems: "center", paddingHorizontal: 12 }}>
                <Text style={{ color: styles.zone.color, fontSize: styles.zone.size, lineHeight: lineHeightFor(styles.zone.size), fontWeight: "600" }}>项目 ▾</Text>
              </View>
              <View style={{ height: rowHeight(styles.project), flexDirection: "row", alignItems: "center", paddingHorizontal: 12 }}>
                <Text style={{ color: styles.project.color, fontSize: styles.project.size, lineHeight: lineHeightFor(styles.project.size), fontWeight: "700" }}>环境配置</Text>
              </View>
              {["排查 Clash Verge 对打印机访问的影响", "规划 PT-002 目录结构"].map((t, i) => (
                <View
                  key={t}
                  style={{ height: rowHeight(styles.session), flexDirection: "row", alignItems: "center", paddingLeft: 32, paddingRight: 12, backgroundColor: i === 0 ? tint(theme.colors.foreground, SELECTED_ALPHA, theme.colors.surface2) : undefined }}
                >
                  <Text numberOfLines={1} style={{ color: styles.session.color, fontSize: styles.session.size, lineHeight: lineHeightFor(styles.session.size) }}>{t}</Text>
                </View>
              ))}
            </View>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      {LEVELS.map(({ level, title, sample }) => {
        const f = FIELDS[level];
        const color = String(current[f.color] ?? "");
        const known = PRESETS.some((p) => p.value === (parseColor(color) ?? color));
        const options = known ? PRESETS : [...PRESETS, { label: `自定义 ${color}`, value: color }];
        const shown: TitleStyle = styles[level];
        return (
          <SettingsSection key={level} title={title}>
            <SettingsCard>
              <SettingsSelect
                label="字号"
                value={`${clampSize(Number(current[f.size]), DEFAULT_APPEARANCE[f.size as keyof typeof DEFAULT_APPEARANCE] as number)}`}
                options={SIZE_OPTIONS}
                onValueChange={(v) => save({ [f.size]: Number(v) })}
              />
              <SettingsSelect
                label="行间距"
                hint="文字上方和下方各留多少 px；行高 = 文字行高 + 两倍行间距，最矮 22px"
                value={`${clampGap(Number(current[f.gap]), DEFAULT_APPEARANCE[f.gap as keyof typeof DEFAULT_APPEARANCE] as number)}`}
                options={GAP_OPTIONS}
                onValueChange={(v) => save({ [f.gap]: Number(v) })}
              />
              <SettingsSelect
                label="颜色"
                value={parseColor(color) ?? color}
                options={options}
                onValueChange={(v) => {
                  setErrors((e) => ({ ...e, [level]: undefined }));
                  remountInput(level);
                  save({ [f.color]: v });
                }}
              />
              <SettingsInput
                key={inputKeys[level]}
                label="自定义颜色"
                hint="十六进制，如 #333 或 #4B5563；留空使用默认"
                initialValue={color}
                placeholder="#4B5563"
                error={errors[level] ?? null}
                onChangeText={(text) => {
                  if (text.trim() === "") {
                    setErrors((e) => ({ ...e, [level]: undefined }));
                    save({ [f.color]: "" });
                    return;
                  }
                  const parsed = parseColor(text);
                  if (!parsed) {
                    setErrors((e) => ({ ...e, [level]: "颜色格式不对，需要 #RGB 或 #RRGGBB" }));
                    return;
                  }
                  setErrors((e) => ({ ...e, [level]: undefined }));
                  save({ [f.color]: parsed });
                }}
              />
              <SettingsRow label="预览" hint={`行高 ${rowHeight(shown)}px`}>
                <View style={{ height: rowHeight(shown), justifyContent: "center", borderWidth: 1, borderColor: theme.colors.border, borderRadius: 4, paddingHorizontal: 8 }}>
                  <Text numberOfLines={1} style={{ color: shown.color, fontSize: shown.size, lineHeight: lineHeightFor(shown.size), fontWeight: level === "session" ? "400" : "700" }}>
                    {sample}
                  </Text>
                </View>
              </SettingsRow>
            </SettingsCard>
          </SettingsSection>
        );
      })}
      <SettingsSection title="重置">
        <SettingsCard>
          <SettingsAction
            label="恢复默认样式"
            hint="区域标题 15 号深灰，项目和会话标题 12 号、跟随主题，行间距回到默认"
            actionLabel="恢复"
            onPress={() => {
              setErrors({});
              setInputKeys((k) => ({ zone: k.zone + 1, project: k.project + 1, session: k.session + 1 }));
              save({ ...DEFAULT_APPEARANCE });
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
