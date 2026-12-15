import { useRef, useState } from "react";
import { Text } from "react-native";
import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsInput, SettingsRow, SettingsSection, SettingsSwitch, type SettingsInputHandle } from "@getpaseo/plugin/client/ui";
import { DEFAULT_SCRATCH, scratchError } from "../../shared/scratch.ts";
import { workspacePolicySettings } from "../../shared/workspace-policy.ts";

export function PolicySettings({ theme }: PluginSurfaceProps) {
  const settings = useSettings(workspacePolicySettings);
  const scratchInput = useRef<SettingsInputHandle>(null);
  const [scratchProblem, setScratchProblem] = useState<string | null>(null);
  if (settings.status === "loading") return <Text style={{ color: theme.colors.foregroundMuted }}>加载中…</Text>;
  if (settings.status !== "ready") {
    return (
      <SettingsSection title="新建 workspace">
        <SettingsCard>
          <SettingsAction label="设置无法读取" hint={settings.error} actionLabel="重新加载" onPress={settings.reload} />
        </SettingsCard>
      </SettingsSection>
    );
  }
  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };
  const warn = { color: theme.colors.statusWarning, fontSize: 12 };
  return (
    <SettingsSection title="新建 workspace">
      <SettingsCard>
        <SettingsRow label="这是什么">
          <Text style={muted}>
            Paseo 的“新建 workspace”每次都会新建一个，即使这个目录已经有了。开启后，对已有 workspace 的目录再新建普通 workspace 会被拒绝，并提示去用现有的。
          </Text>
        </SettingsRow>
        <SettingsRow label="请注意">
          <Text style={warn}>
            这与 Paseo 的默认行为相反。想按 Paseo 默认方式随意新建 workspace，请保持关闭。worktree 型的 workspace 不受限制。把这个插件提供给别人使用时，请提醒对方这一点。
          </Text>
        </SettingsRow>
        <SettingsSwitch
          label="禁止为已有 workspace 的目录再建一个"
          hint="默认关闭。侧边栏项目行的 + 总是打开已有的默认 workspace，不受这项影响。"
          value={settings.values.blockDuplicates}
          onValueChange={(blockDuplicates) => void settings.save({ ...settings.values, blockDuplicates }, settings.revision)}
        />
      </SettingsCard>
      <SettingsCard>
        <SettingsInput
          ref={scratchInput}
          label="无项目会话的暂存目录"
          hint={`在「(无项目)」行点 + 新建的会话放在这里，目录不存在会自动创建。留空使用 ${DEFAULT_SCRATCH}。`}
          initialValue={settings.values.scratchDir}
          placeholder={DEFAULT_SCRATCH}
          error={scratchProblem}
          onChangeText={() => setScratchProblem(null)}
        />
        <SettingsAction
          label="保存暂存目录"
          actionLabel="保存"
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
