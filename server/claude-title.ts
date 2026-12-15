import { appendFileSync, existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface ClaudeFs {
  list(dir: string): string[];
  exists(path: string): boolean;
  append(path: string, text: string): void;
}

const realFs: ClaudeFs = {
  list: (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  },
  exists: (p) => existsSync(p),
  append: (p, text) => appendFileSync(p, text, "utf8"),
};

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isClaudeProvider(provider: string): boolean {
  return provider === "claude" || provider.startsWith("claude/");
}

export function claudeProjectsDir(env: Record<string, string | undefined>, home: string): string {
  return join(env.CLAUDE_CONFIG_DIR?.trim() || join(home, ".claude"), "projects");
}

/** The line Claude Code's own /rename writes: the newest custom-title in a session file is its name. */
export function titleLine(sessionId: string, title: string): string {
  return JSON.stringify({ type: "custom-title", customTitle: title, sessionId }) + "\n";
}

/** Session files sit in one folder per working directory; searching by file name avoids reproducing Claude's folder-name encoding. */
export function findSessionFile(projectsDir: string, sessionId: string, fs: ClaudeFs = realFs): string | null {
  if (!SESSION_ID.test(sessionId)) return null;
  for (const folder of fs.list(projectsDir)) {
    const candidate = join(projectsDir, folder, `${sessionId}.jsonl`);
    if (fs.exists(candidate)) return candidate;
  }
  return null;
}

export function renameClaudeSession(
  sessionId: string,
  title: string,
  options: { projectsDir?: string; fs?: ClaudeFs } = {},
): void {
  const fs = options.fs ?? realFs;
  const dir = options.projectsDir ?? claudeProjectsDir(process.env, homedir());
  if (!SESSION_ID.test(sessionId)) throw new Error("会话 ID 格式不对，不能写入 Claude 的会话文件");
  const file = findSessionFile(dir, sessionId, fs);
  if (!file) throw new Error("没有找到这个会话的 Claude 会话文件（可能还没有产生任何内容）");
  fs.append(file, titleLine(sessionId, title));
}
