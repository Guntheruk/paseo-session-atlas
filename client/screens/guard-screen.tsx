import { useCallback, useRef } from "react";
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
import { guardSettings } from "../../shared/guard.ts";
import { useT } from "../i18n.ts";

type Values = { enabled: boolean; scope: "imported" | "all"; codexPath: string };

export function GuardSettings({ theme }: PluginSurfaceProps) {
  const { t } = useT();
  const settings = useSettings(guardSettings);
  const latest = useRef(settings);
  latest.current = settings;
  const save = useCallback((change: Partial<Values>) => {
    const s = latest.current;
    if (s.status !== "ready") return;
    void s.save({ ...s.values, ...change }, s.revision);
  }, []);

  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>{t("common.loading")}</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("guard.sectionTitle")}>
        <SettingsCard>
          <SettingsAction label={t("common.settingsUnreadable")} hint={settings.error} actionLabel={t("common.reload")} onPress={settings.reload} />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const v = settings.values;
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 18 };
  const warn = { color: theme.colors.statusWarning, fontSize: 12, lineHeight: 18, fontWeight: "600" as const };

  return (
    <View>
      <SettingsSection title={t("guard.sectionTitle")}>
        <SettingsCard>
          <SettingsRow label={t("guard.whatIsIt")}>
            <Text style={muted}>{t("guard.whatIsItBody")}</Text>
          </SettingsRow>
          <SettingsRow label={t("guard.caution")}>
            <Text style={warn}>{t("guard.cautionBody")}</Text>
          </SettingsRow>
          <SettingsSwitch
            label={t("guard.enableLabel")}
            hint={t("guard.enableHint")}
            value={v.enabled}
            onValueChange={(enabled) => save({ enabled })}
          />
          <SettingsSelect
            label={t("guard.scopeLabel")}
            hint={t("guard.scopeHint")}
            value={v.scope}
            options={[
              { label: t("guard.scopeAll"), value: "all" },
              { label: t("guard.scopeImported"), value: "imported" },
            ]}
            onValueChange={(scope) => save({ scope })}
            disabled={!v.enabled}
          />
          <SettingsInput
            label={t("guard.codexPathLabel")}
            hint={t("guard.codexPathHint")}
            initialValue={v.codexPath}
            placeholder={t("guard.codexPathPlaceholder")}
            onChangeText={(codexPath) => save({ codexPath: codexPath.trim() })}
            disabled={!v.enabled}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title={t("guard.howSection")}>
        <SettingsCard>
          <SettingsRow label={t("guard.timingLabel")}>
            <Text style={muted}>{t("guard.timingBody")}</Text>
          </SettingsRow>
          <SettingsRow label={t("guard.behaviorLabel")}>
            <Text style={muted}>{t("guard.behaviorBody")}</Text>
          </SettingsRow>
          <SettingsRow label={t("guard.logsLabel")}>
            <Text style={muted}>{t("guard.logsBody")}</Text>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
