import { useCallback, useRef, useState } from "react";
import { Text, View } from "react-native";
import { useSettings, type PluginClientContext, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import {
  DEFAULT_AGENTSVIEW_URL,
  DEFAULT_NATIVE_SOURCES,
  reservoirSettings,
  reservoirStatus,
  type NativeSources,
  type ReservoirMode,
} from "../../shared/reservoir.ts";
import { useT } from "../i18n.ts";

type Values = { mode: ReservoirMode; agentsviewUrl: string; nativeSources: NativeSources };

export function createReservoirSettings(client: PluginClientContext) {
  return function ReservoirSettings({ theme }: PluginSurfaceProps) {
    const { t } = useT();
    const settings = useSettings(reservoirSettings);
    const latest = useRef(settings);
    latest.current = settings;
    const [testing, setTesting] = useState(false);
    const [statusNote, setStatusNote] = useState<string | null>(null);

    const save = useCallback((change: Partial<Values>) => {
      const s = latest.current;
      if (s.status !== "ready") return;
      void s.save({ ...s.values, ...change }, s.revision);
    }, []);

    if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>{t("common.loading")}</Text>;
    if (settings.status !== "ready") {
      return (
        <SettingsSection title={t("reservoir.sectionTitle")}>
          <SettingsCard>
            <SettingsAction label={t("common.settingsUnreadable")} hint={settings.error} actionLabel={t("common.reload")} onPress={settings.reload} />
          </SettingsCard>
        </SettingsSection>
      );
    }

    const v = settings.values;
    const sources: NativeSources = { ...DEFAULT_NATIVE_SOURCES, ...(v.nativeSources ?? {}) };
    const muted = { color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 18 };

    const updateSource = (patch: Partial<NativeSources>) => {
      setStatusNote(null);
      save({ nativeSources: { ...sources, ...patch } });
    };

    const runTest = async () => {
      if (testing) return;
      setTesting(true);
      setStatusNote(null);
      try {
        const res = await client.rpc(reservoirStatus, {
          modeOverride: v.mode,
          urlOverride: v.agentsviewUrl,
          nativeSourcesOverride: sources,
        });
        if (res.mode === "off") setStatusNote(t("reservoir.statusOff"));
        else if (res.available) setStatusNote(t("reservoir.statusOk", { count: res.totalSessions ?? 0 }));
        else setStatusNote(t("reservoir.statusFail", { reason: res.reason ?? "unknown" }));
      } catch (e) {
        setStatusNote(t("reservoir.statusFail", { reason: e instanceof Error ? e.message : String(e) }));
      } finally {
        setTesting(false);
      }
    };

    return (
      <View>
        <SettingsSection title={t("reservoir.sectionTitle")}>
          <SettingsCard>
            <SettingsRow label={t("reservoir.introLabel")}>
              <Text style={muted}>{t("reservoir.introBody")}</Text>
            </SettingsRow>
            <SettingsSelect
              label={t("reservoir.modeLabel")}
              hint={t("reservoir.modeHint")}
              value={v.mode}
              options={[
                { label: t("reservoir.modeOff"), value: "off" },
                { label: t("reservoir.modeNative"), value: "native" },
                { label: t("reservoir.modeAgentsView"), value: "agentsview" },
              ]}
              onValueChange={(mode) => {
                setStatusNote(null);
                save({ mode });
              }}
            />
            {v.mode === "agentsview" ? (
              <>
                <SettingsInput
                  label={t("reservoir.urlLabel")}
                  hint={t("reservoir.urlHint")}
                  initialValue={v.agentsviewUrl || DEFAULT_AGENTSVIEW_URL}
                  placeholder={t("reservoir.urlPlaceholder")}
                  onChangeText={(agentsviewUrl) => save({ agentsviewUrl: agentsviewUrl.trim() || DEFAULT_AGENTSVIEW_URL })}
                />
                <SettingsSwitch
                  label={t("reservoir.filterOneShotLabel")}
                  hint={t("reservoir.filterOneShotHint")}
                  value
                  onValueChange={() => undefined}
                  disabled
                />
              </>
            ) : null}
            <SettingsAction
              label={t("reservoir.testLabel")}
              hint={statusNote ?? undefined}
              actionLabel={testing ? t("reservoir.testing") : t("reservoir.testAction")}
              onPress={() => void runTest()}
              disabled={testing || v.mode === "off"}
            />
          </SettingsCard>
        </SettingsSection>

        {v.mode === "native" ? (
          <SettingsSection title={t("reservoir.nativeSourcesTitle")}>
            <SettingsCard>
              <SettingsSwitch
                label="Codex"
                hint={t("reservoir.sourceCodexHint")}
                value={sources.codex}
                onValueChange={(codex) => updateSource({ codex })}
              />
              <SettingsSwitch
                label="Claude Code"
                hint={t("reservoir.sourceClaudeHint")}
                value={sources.claude}
                onValueChange={(claude) => updateSource({ claude })}
              />
              <SettingsSwitch
                label="OpenCode"
                hint={t("reservoir.sourceOpencodeHint")}
                value={false}
                onValueChange={() => undefined}
                disabled
              />
            </SettingsCard>
          </SettingsSection>
        ) : null}
      </View>
    );
  };
}
