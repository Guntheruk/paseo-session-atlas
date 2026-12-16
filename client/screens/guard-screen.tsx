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

type Values = { enabled: boolean; scope: "imported" | "all"; codexPath: string };

export function GuardSettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(guardSettings);
  const latest = useRef(settings);
  latest.current = settings;
  const save = useCallback((change: Partial<Values>) => {
    const s = latest.current;
    if (s.status !== "ready") return;
    void s.save({ ...s.values, ...change }, s.revision);
  }, []);

  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>加载中…</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="归档守护">
        <SettingsCard>
          <SettingsAction label="设置无法读取" hint={settings.error} actionLabel="重新加载" onPress={settings.reload} />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const v = settings.values;
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12, lineHeight: 18 };
  const warn = { color: theme.colors.statusWarning, fontSize: 12, lineHeight: 18, fontWeight: "600" as const };

  return (
    <View>
      <SettingsSection title="归档守护">
        <SettingsCard>
          <SettingsRow label="这是什么">
            <Text style={muted}>
              Paseo 默认会在你归档一个 Codex 会话时（包括关闭它的 tab），同步把 Codex 里对应的会话也归档。开启守护后，插件会在 Paseo 归档之后立即把 Codex 里的会话恢复为未归档。Paseo 里的归档状态不受影响，侧边栏仍会列出它，点击即可重新打开。
            </Text>
          </SettingsRow>
          <SettingsRow label="请注意">
            <Text style={warn}>
              这与 Paseo 的默认行为相反。如果你想要 Paseo 的默认行为（在 Paseo 里归档就同步归档 Codex），请保持关闭。把这个插件提供给别人使用时，请提醒对方这一点。
            </Text>
          </SettingsRow>
          <SettingsSwitch
            label="启用归档守护"
            hint="默认关闭。守护只响应 Paseo 发起的归档，不影响你在 Codex 里自己做的归档。"
            value={v.enabled}
            onValueChange={(enabled) => save({ enabled })}
          />
          <SettingsSelect
            label="处理范围"
            hint="「导入会话」靠 source=codex 标签识别，只有用 codex2paseo 脚本导入的才有。在 Paseo 界面里手动导入的会话没有这个标签，不会被保护，想保护它们请选「所有 Codex 会话」。"
            value={v.scope}
            options={[
              { label: "所有 Codex 会话（推荐）", value: "all" },
              { label: "只处理带 source=codex 标签的会话", value: "imported" },
            ]}
            onValueChange={(scope) => save({ scope })}
            disabled={!v.enabled}
          />
          <SettingsInput
            label="Codex 程序路径"
            hint="留空则自动查找（nvm 安装的 Codex、/opt/homebrew/bin、/usr/local/bin、ChatGPT.app 内置的版本）"
            initialValue={v.codexPath}
            placeholder="例如 /usr/local/bin/codex"
            onChangeText={(codexPath) => save({ codexPath: codexPath.trim() })}
            disabled={!v.enabled}
          />
        </SettingsCard>
      </SettingsSection>
      <SettingsSection title="工作方式与限制">
        <SettingsCard>
          <SettingsRow label="恢复时机">
            <Text style={muted}>Paseo 归档后约 0.5、3、8 秒各尝试恢复一次，因为 Paseo 同步归档 Codex 的时间点不固定。短时间内关闭很多 tab 会合并处理。</Text>
          </SettingsRow>
          <SettingsRow label="可能的现象">
            <Text style={muted}>在 Codex 桌面版里，该会话可能先短暂出现在已归档里再恢复；桌面版的列表可能需要刷新才会更新。</Text>
          </SettingsRow>
          <SettingsRow label="查看结果">
            <Text style={muted}>每次处理的结果会写入插件日志：paseo plugin logs session-atlas</Text>
          </SettingsRow>
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}
