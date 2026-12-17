import { useRef, useState } from "react";
import { Text } from "react-native";
import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, SettingsSwitch, type SettingsInputHandle } from "@getpaseo/plugin/client/ui";
import { DEFAULT_SCRATCH, scratchError } from "../../shared/scratch.ts";
import { workspacePolicySettings } from "../../shared/workspace-policy.ts";
import { useT } from "../i18n.ts";

export function PolicySettings({ theme }: PluginSurfaceProps) {
  const { t } = useT();
  const settings = useSettings(workspacePolicySettings);
  const scratchInput = useRef<SettingsInputHandle>(null);
  const [scratchProblem, setScratchProblem] = useState<string | null>(null);
  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>{t("common.loading")}</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title={t("policy.sectionTitle")}>
        <SettingsCard>
          <SettingsAction label={t("common.settingsUnreadable")} hint={settings.error} actionLabel={t("common.reload")} onPress={settings.reload} />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  const warn = { color: theme.colors.statusWarning, fontSize: 12 };
  return (
    <SettingsSection title={t("policy.sectionTitle")}>
      <SettingsCard>
        <SettingsRow label={t("policy.whatIsIt")}>
          <Text style={muted}>{t("policy.whatIsItBody")}</Text>
        </SettingsRow>
        <SettingsRow label={t("policy.caution")}>
          <Text style={warn}>{t("policy.cautionBody")}</Text>
        </SettingsRow>
        <SettingsSwitch
          label={t("policy.notifyDuplicateNamesLabel")}
          hint={t("policy.notifyDuplicateNamesHint")}
          value={settings.values.notifyDuplicateNames}
          onValueChange={(notifyDuplicateNames) => void settings.save({ ...settings.values, notifyDuplicateNames }, settings.revision)}
        />
        <SettingsSwitch
          label={t("policy.blockLabel")}
          hint={t("policy.blockHint")}
          value={settings.values.blockDuplicates}
          onValueChange={(blockDuplicates) => void settings.save({ ...settings.values, blockDuplicates }, settings.revision)}
        />
      </SettingsCard>
      <SettingsCard>
        <SettingsInput
          ref={scratchInput}
          label={t("policy.scratchLabel")}
          hint={t("policy.scratchHint", { defaultDir: DEFAULT_SCRATCH })}
          initialValue={settings.values.scratchDir}
          placeholder={DEFAULT_SCRATCH}
          error={scratchProblem}
          onChangeText={() => setScratchProblem(null)}
        />
        <SettingsAction
          label={t("policy.saveScratchLabel")}
          actionLabel={t("common.save")}
          onPress={() => {
            const text = scratchInput.current?.getText() ?? "";
            const problem = scratchError(text);
            setScratchProblem(problem);
            if (!problem) void settings.save({ ...settings.values, scratchDir: text.trim() }, settings.revision);
          }}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
