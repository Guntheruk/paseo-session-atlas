import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const agentRename = defineRpc({
  name: "agent.rename",
  input: z.object({ id: z.string(), name: z.string(), provider: z.string(), sessionId: z.string() }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
    /** What happened at the coding agent itself, after the Paseo title was changed. */
    sync: z.enum(["synced", "skipped", "failed"]).optional(),
    syncNote: z.string().optional(),
  }),
});

export function titleError(name: string): string | null {
  const t = name.trim();
  if (!t) return "标题不能为空";
  if (/[\r\n]/.test(t)) return "标题不能换行";
  if (t.length > 200) return "标题不能超过 200 个字";
  return null;
}
