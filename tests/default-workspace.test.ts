import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DEFAULT_KEY, LEGACY_DEFAULT_KEY, pickDefaultWorkspace, primaryRoot, type WorkspaceLite } from "../client/model/default-workspace.ts";
import { EMPTY_RULES, addRoot, renameProject } from "../client/model/rules.ts";

const ws = (id: string, directory: string, over: Partial<WorkspaceLite> = {}): WorkspaceLite => ({ id, name: "x", directory, kind: "directory", agents: 0, ...over });
const known = [{ name: "Agent记忆方案", roots: ["/d/Agent记忆方案", "/w/kevin-brain"] }];

describe("primaryRoot", () => {
  test("a directory the user added wins over everything", () => {
    const rules = addRoot(EMPTY_RULES, "Agent记忆方案", "/mine/");
    assert.equal(primaryRoot({ project: "Agent记忆方案", rules, known, cwds: ["/c"] }), "/mine");
  });
  test("otherwise the first root Codex lists, found through a renamed or differently written name", () => {
    assert.equal(primaryRoot({ project: "agent_记忆方案", rules: EMPTY_RULES, known, cwds: [] }), "/d/Agent记忆方案");
    const renamed = renameProject(EMPTY_RULES, "Agent记忆方案", "记忆");
    assert.equal(primaryRoot({ project: "记忆", rules: renamed, known, cwds: [] }), "/d/Agent记忆方案");
  });
  test("otherwise the directory most sessions ran in", () => {
    assert.equal(primaryRoot({ project: "新", rules: EMPTY_RULES, known: [], cwds: ["/a", "/b", "/b/", "rel"] }), "/b");
  });
  test("nothing to go on gives null", () => {
    assert.equal(primaryRoot({ project: "新", rules: EMPTY_RULES, known: [], cwds: [] }), null);
  });
});

describe("pickDefaultWorkspace", () => {
  test("none for the directory gives null", () => {
    assert.equal(pickDefaultWorkspace("/p", "P", [ws("1", "/other")]), null);
  });
  test("a worktree workspace is never the default", () => {
    assert.equal(pickDefaultWorkspace("/p", "P", [ws("1", "/p", { kind: "worktree" })]), null);
  });
  test("prefers the marked one, then the one named like the project, then the busiest", () => {
    const marked = ws("m", "/p", { metadata: { [DEFAULT_KEY]: { default: true } } });
    const named = ws("n", "/p", { name: "P" });
    const busy = ws("b", "/p", { agents: 9 });
    assert.equal(pickDefaultWorkspace("/p", "P", [busy, named, marked])?.id, "m");
    assert.equal(pickDefaultWorkspace("/p", "P", [busy, named])?.id, "n");
    assert.equal(pickDefaultWorkspace("/p/", "P", [ws("a", "/p", { agents: 1 }), busy])?.id, "b");
  });
  test("recognizes legacy codex-sidebar default metadata for backward compatibility", () => {
    const legacy = ws("leg", "/p", { metadata: { [LEGACY_DEFAULT_KEY]: { default: true } } });
    const busy = ws("b", "/p", { agents: 9 });
    assert.equal(pickDefaultWorkspace("/p", "P", [busy, legacy])?.id, "leg");
  });
});
