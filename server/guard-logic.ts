export interface GuardConfig {
  enabled: boolean;
  scope: "imported" | "all";
}

export interface AgentFacts {
  provider: string;
  labels: Readonly<Record<string, string>>;
  sessionId: string | null;
}

export type Decision = { restore: true; threadId: string } | { restore: false; reason: string };

export function isCodexProvider(provider: string): boolean {
  return provider === "codex" || provider.startsWith("codex/");
}

/**
 * Whether the Codex thread behind an archived Paseo agent should be restored.
 * "imported" only covers agents this toolkit imported (labelled source=codex with a codexThread);
 * "all" covers any Codex agent that has a provider session.
 */
export function decide(facts: AgentFacts, config: GuardConfig): Decision {
  if (!config.enabled) return { restore: false, reason: "guard is off" };
  if (!isCodexProvider(facts.provider)) return { restore: false, reason: "not a Codex agent" };
  const labelled = facts.labels.source === "codex" && facts.labels.codexThread ? facts.labels.codexThread : null;
  if (config.scope === "imported") {
    return labelled
      ? { restore: true, threadId: labelled }
      : {
          restore: false,
          reason:
            'no source=codex / codexThread label, so it is not counted as imported (sessions imported by hand in Paseo have none); set the scope to "all Codex sessions" to include it',
        };
  }
  const threadId = labelled ?? facts.sessionId;
  return threadId ? { restore: true, threadId } : { restore: false, reason: "no Codex session id" };
}

export interface FsApi {
  exists(path: string): boolean;
  list(path: string): string[];
}

/** Where a Codex binary usually lives on macOS, most specific first. */
export function codexCandidates(home: string, fs: FsApi): string[] {
  const found: string[] = [];
  const nvm = `${home}/.nvm/versions/node`;
  for (const version of [...fs.list(nvm)].sort().reverse()) {
    const pkgs = `${nvm}/${version}/lib/node_modules/@openai/codex/node_modules/@openai`;
    for (const pkg of fs.list(pkgs).filter((n) => n.startsWith("codex-"))) {
      const vendor = `${pkgs}/${pkg}/vendor`;
      for (const triple of fs.list(vendor)) found.push(`${vendor}/${triple}/bin/codex`);
    }
    found.push(`${nvm}/${version}/bin/codex`);
  }
  found.push("/opt/homebrew/bin/codex", "/usr/local/bin/codex");
  found.push("/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex");
  return found;
}

/** A configured path wins and is never second-guessed; otherwise the first candidate that exists. */
export function findCodex(configured: string, home: string, fs: FsApi): string | null {
  const given = configured.trim();
  if (given) return given;
  return codexCandidates(home, fs).find((p) => fs.exists(p)) ?? null;
}
