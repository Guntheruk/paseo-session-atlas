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
import { useT } from "../i18n.ts";

type Level = "zone" | "project" | "session";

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

export function StyleSettings({ theme }: PluginSurfaceProps) {
  const { t } = useT();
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

  const levels: { level: Level; title: string; sample: string }[] = [
    { level: "zone", title: t("appearance.levelZone"), sample: t("appearance.levelZoneSample") },
    { level: "project", title: t("appearance.levelProject"), sample: t("appearance.levelProjectSample") },
    { level: "session", title: t("appearance.levelSession"), sample: t("appearance.levelSessionSample") },
  ];

  const presets = [
    { label: t("appearance.colorDefault"), value: "" },
    { label: t("appearance.colorDarkGray"), value: "#4B5563" },
    { label: t("appearance.colorMidGray"), value: "#6B7280" },
    { label: t("appearance.colorBlack"), value: "#111111" },
    { label: t("appearance.colorBlue"), value: "#2563EB" },
    { label: t("appearance.colorGreen"), value: "#16A34A" },
    { label: t("appearance.colorRed"), value: "#DC2626" },
  ];

  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>{t("common.loading")}</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("appearance.sectionTitle")}>
        <SettingsCard>
          <SettingsAction label={t("common.settingsUnreadable")} hint={settings.error} actionLabel={t("common.reload")} onPress={settings.reload} />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const current = settings.values;

  return (
    <View>
      <SettingsSection title={t("appearance.displaySection")}>
        <SettingsCard>
          <SettingsSwitch
            label={t("appearance.byWorkspaceLabel")}
            hint={t("appearance.byWorkspaceHint")}
            value={current.showWorkspaces}
            onValueChange={(showWorkspaces) => save({ showWorkspaces })}
          />
          <SettingsSwitch
            label={t("appearance.showTimingsLabel")}
            hint={t("appearance.showTimingsHint")}
            value={current.showTimings}
            onValueChange={(showTimings) => save({ showTimings })}
          />
          <SettingsInput
            label={t("appearance.focusBucketsLabel")}
            hint={t("appearance.focusBucketsHint")}
            initialValue={current.focusBuckets || "3, 7, 14, 30"}
            placeholder="3, 7, 14, 30"
            onChangeText={(focusBuckets) => save({ focusBuckets: focusBuckets.trim() })}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("appearance.previewSection")}>
        <SettingsCard>
          <SettingsRow label={t("appearance.previewLabel")} hint={t("appearance.previewHint")}>
            <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 6, paddingVertical: 4 }}>
              <View style={{ height: rowHeight(styles.zone), flexDirection: "row", alignItems: "center", paddingHorizontal: 12 }}>
                <Text style={{ color: styles.zone.color, fontSize: styles.zone.size, lineHeight: lineHeightFor(styles.zone.size), fontWeight: "600" }}>
                  {t("appearance.previewZone")}
                </Text>
              </View>
              <View style={{ height: rowHeight(styles.project), flexDirection: "row", alignItems: "center", paddingHorizontal: 12 }}>
                <Text style={{ color: styles.project.color, fontSize: styles.project.size, lineHeight: lineHeightFor(styles.project.size), fontWeight: "700" }}>
                  {t("appearance.previewProject")}
                </Text>
              </View>
              {[t("appearance.previewSession1"), t("appearance.previewSession2")].map((label, i) => (
                <View
                  key={label}
                  style={{ height: rowHeight(styles.session), flexDirection: "row", alignItems: "center", paddingLeft: 32, paddingRight: 12, backgroundColor: i === 0 ? tint(theme.colors.foreground, SELECTED_ALPHA, theme.colors.surface2) : undefined }}
                >
                  <Text numberOfLines={1} style={{ color: styles.session.color, fontSize: styles.session.size, lineHeight: lineHeightFor(styles.session.size) }}>{label}</Text>
                </View>
              ))}
            </View>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
      {levels.map(({ level, title, sample }) => {
        const f = FIELDS[level];
        const color = String(current[f.color] ?? "");
        const known = presets.some((p) => p.value === (parseColor(color) ?? color));
        const options = known ? presets : [...presets, { label: t("appearance.colorCustomOption", { color }), value: color }];
        const shown: TitleStyle = styles[level];
        return (
          <SettingsSection key={level} title={title}>
            <SettingsCard>
              <SettingsSelect
                label={t("appearance.fontSize")}
                value={`${clampSize(Number(current[f.size]), DEFAULT_APPEARANCE[f.size as keyof typeof DEFAULT_APPEARANCE] as number)}`}
                options={SIZE_OPTIONS}
                onValueChange={(v) => save({ [f.size]: Number(v) })}
              />
              <SettingsSelect
                label={t("appearance.rowGap")}
                hint={t("appearance.rowGapHint")}
                value={`${clampGap(Number(current[f.gap]), DEFAULT_APPEARANCE[f.gap as keyof typeof DEFAULT_APPEARANCE] as number)}`}
                options={GAP_OPTIONS}
                onValueChange={(v) => save({ [f.gap]: Number(v) })}
              />
              <SettingsSelect
                label={t("appearance.color")}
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
                label={t("appearance.customColor")}
                hint={t("appearance.customColorHint")}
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
                    setErrors((e) => ({ ...e, [level]: t("appearance.colorInvalid") }));
                    return;
                  }
                  setErrors((e) => ({ ...e, [level]: undefined }));
                  save({ [f.color]: parsed });
                }}
              />
              <SettingsRow label={t("appearance.previewRow")} hint={t("appearance.previewRowHeight", { height: rowHeight(shown) })}>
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
      <SettingsSection title={t("appearance.resetSection")}>
        <SettingsCard>
          <SettingsAction
            label={t("appearance.resetLabel")}
            hint={t("appearance.resetHint")}
            actionLabel={t("appearance.resetAction")}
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
