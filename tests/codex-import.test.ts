import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { applyMap } from "../shared/import-paths.ts";
import { DEFAULT_FILTER, hiddenImportedMatchCount, visibleThreads } from "../client/model/import-model.ts";
import { agentIdFrom, importArgs, importThreads, readThreads, repairItems, repairThreads, stateDatabase, type Db, type Env, type Run } from "../server/codex-import.ts";
import { repairNeeds, type AgentInfo, displayName, findProject, groupName, labelsFor, NO_PROJECT, parseState, projectAddedMs, projectName, threadKind, type CodexThread } from "../shared/codex-import.ts";

const state = parseState({
  "local-projects": {
    a: { name: "Alpha-Docs", rootPaths: ["/docs/Alpha-Docs", "/code/notes-repo"], createdAt: 111 },
    b: { name: "Deep", rootPaths: ["/docs/Alpha-Docs/deep"], createdAt: 222 },
    c: { name: "指派的", rootPaths: [] },
  },
  "thread-project-assignments": { t1: { projectId: "c" }, t2: { projectId: "gone" } },
  "projectless-thread-ids": ["t3"],
});

describe("findProject", () => {
  test("an explicit assignment wins over the directory", () => {
    assert.equal(projectName(findProject("t1", "/docs/Alpha-Docs", state)), "指派的");
  });
  test("an assignment to a project that no longer exists falls back to the directory", () => {
    assert.equal(projectName(findProject("t2", "/code/notes-repo/x", state)), "Alpha-Docs");
  });
  test("the longest matching root wins", () => {
    assert.equal(projectName(findProject("x", "/docs/Alpha-Docs/deep/sub", state)), "Deep");
  });
  test("a projectless thread stays projectless even under a root", () => {
    assert.equal(findProject("t3", "/docs/Alpha-Docs", state), null);
  });
  test("a sibling directory with the same prefix is not under the root", () => {
    assert.equal(findProject("x", "/docs/Alpha-Docs2", state), null);
  });
  test("no project reads as no project, with no added time", () => {
    assert.equal(projectName(null), NO_PROJECT);
    assert.equal(projectAddedMs(null), 0);
    assert.equal(projectAddedMs(findProject("x", "/code/notes-repo", state)), 111);
  });
  test("unexpected state files give an empty state instead of throwing", () => {
    for (const raw of [null, 5, "x", [], { "local-projects": [] }]) assert.equal(findProject("x", "/p", parseState(raw)), null);
  });
});

describe("naming and kinds", () => {
  test("the name is the first non-empty line, cut at 100 characters", () => {
    assert.equal(displayName("  \nfirst\nsecond", null, "abcdef123"), "first");
    assert.equal(displayName("", "标题\n更多", "abcdef123"), "标题");
    assert.equal(displayName(null, null, "abcdef123"), "abcdef12");
    assert.equal(displayName("x".repeat(150), null, "i").length, 100);
  });
  test("thread source decides the kind, a JSON source means a sub-agent", () => {
    assert.equal(threadKind("vscode", "user"), "user");
    assert.equal(threadKind('{"subAgent":{}}', null), "subagent");
    assert.equal(threadKind("cli", null), "cli");
    assert.equal(threadKind(null, null), "unknown");
  });
  test("a projectless thread is grouped by its git repository", () => {
    assert.equal(groupName(NO_PROJECT, "repo"), "repo");
    assert.equal(groupName(NO_PROJECT, null), NO_PROJECT);
    assert.equal(groupName("P", "repo"), "P");
  });
});

describe("labelsFor", () => {
  test("carries what the sidebar and guard read, and strips , and =", () => {
    const labels = labelsFor({ id: "t", project: "a,b=c", group: "g", recencyMs: 5, projectAdded: 0 });
    assert.deepEqual(labels, { source: "codex", codexProject: "a b c", codexGroup: "g", codexThread: "t", codexLastActive: "5" });
  });
  test("the project's added time is included only when known", () => {
    assert.equal(labelsFor({ id: "t", project: "p", group: "p", recencyMs: 1, projectAdded: 9 }).codexProjectAdded, "9");
  });
});

describe("stateDatabase", () => {
  test("picks the highest-numbered state file and ignores the rest", () => {
    const list = () => ["state_5.sqlite", "state_12.sqlite", "state_5.sqlite-wal", "logs_2.sqlite"];
    assert.equal(stateDatabase("/h", list), "/h/state_12.sqlite");
  });
  test("none, or an unreadable directory, gives null", () => {
    assert.equal(stateDatabase("/h", () => ["logs_2.sqlite"]), null);
    assert.equal(stateDatabase("/h", () => { throw new Error("nope"); }), null);
  });
});

const COLUMNS = ["id", "name", "title", "cwd", "archived", "recency_at_ms", "updated_at_ms", "thread_source", "source", "git_branch"];

function fakeDb(columns: string[], rows: unknown[]): Db {
  return {
    prepare: (sql: string) => ({ all: () => (sql.startsWith("pragma") ? columns.map((name) => ({ name })) : rows) }),
    close() {},
  };
}

const env: Env = { list: () => ["state_5.sqlite"], exists: (p) => p === "/code/repo/.git", isDir: (p) => p !== "/gone", readState: () => ({}) };

describe("readThreads", () => {
  const row = (over: Record<string, unknown>) => ({ id: "i", name: null, title: "T", cwd: "/p", archived: 0, recency: 1, thread_source: "user", source: "vscode", git_branch: null, ...over });
  test("lists newest first, with imported state, git group and missing directories", async () => {
    const open = async () => fakeDb(COLUMNS, [row({ id: "old", recency: 1 }), row({ id: "new", recency: 9, cwd: "/code/repo/sub", git_branch: "main" }), row({ id: "gone", recency: 5, cwd: "/gone", archived: 1 })]);
    const r = await readThreads("/h", new Map([["old", "agent-1"]]), env, open);
    assert.equal(r.error, undefined);
    assert.deepEqual(r.threads.map((t) => t.id), ["new", "gone", "old"]);
    assert.equal(r.threads[0]?.group, "repo");
    assert.equal(r.threads[0]?.branch, "main");
    assert.equal(r.threads[1]?.cwdExists, false);
    assert.equal(r.threads[1]?.archived, true);
    assert.equal(r.threads[2]?.agentId, "agent-1");
  });
  test("a changed schema reports which columns are missing and returns nothing", async () => {
    const open = async () => fakeDb(COLUMNS.filter((c) => c !== "recency_at_ms"), []);
    const r = await readThreads("/h", new Map(), env, open);
    assert.deepEqual(r.threads, []);
    assert.match(r.error ?? "", /recency_at_ms/);
  });
  test("a database that cannot be opened is reported, not thrown", async () => {
    const r = await readThreads("/h", new Map(), env, async () => { throw new Error("locked"); });
    assert.match(r.error ?? "", /locked/);
  });
  test("an unreadable state file only loses project names", async () => {
    const broken: Env = { ...env, readState: () => { throw new Error("bad json"); } };
    const r = await readThreads("/h", new Map(), broken, async () => fakeDb(COLUMNS, [row({ id: "a" })]));
    assert.equal(r.threads[0]?.project, NO_PROJECT);
  });
});

const thread = (over: Partial<CodexThread> = {}): CodexThread => ({ id: "t1", name: "标题", cwd: "/p", mappedCwd: "/p", project: "P", group: "P", projectAdded: 0, recencyMs: 7, branch: "", archived: false, kind: "user", cwdExists: true, agentId: null, ...over });

describe("importArgs / agentIdFrom", () => {
  test("passes provider, directory and every label", () => {
    const args = importArgs(thread(), "/q");
    assert.deepEqual(args.slice(0, 7), ["import", "t1", "--provider", "codex", "--cwd", "/q", "--json"]);
    assert.ok(args.includes("source=codex"));
    assert.ok(args.includes("codexThread=t1"));
  });
  test("reads the agent id from either field and ignores anything else", () => {
    assert.equal(agentIdFrom('{"id":"a1"}'), "a1");
    assert.equal(agentIdFrom('{"agentId":"a2"}'), "a2");
    assert.equal(agentIdFrom("not json"), null);
    assert.equal(agentIdFrom("{}"), null);
  });
});

describe("importThreads", () => {
  const ok = (stdout = '{"id":"new-agent"}') => ({ ok: true, stdout });
  test("imports, then renames to the Codex title", async () => {
    const calls: string[][] = [];
    const run: Run = async (_c, args) => { calls.push(args); return ok(); };
    const r = await importThreads([{ id: "t1", cwd: "/p" }], [thread()], "paseo", run);
    assert.deepEqual(r, [{ id: "t1", ok: true, agentId: "new-agent", renamed: true }]);
    assert.deepEqual(calls[1], ["agent", "update", "new-agent", "--name", "标题"]);
  });
  test("a failed import is reported and the next thread still runs", async () => {
    const run: Run = async (_c, args) => (args[1] === "t1" ? { ok: false, stdout: "", error: "boom" } : ok());
    const r = await importThreads([{ id: "t1", cwd: "/p" }, { id: "t2", cwd: "/p" }], [thread(), thread({ id: "t2" })], "paseo", run);
    assert.equal(r[0]?.ok, false);
    assert.equal(r[0]?.error, "boom");
    assert.equal(r[1]?.ok, true);
  });
  test("already imported, unknown and stale-mapping items never reach paseo", async () => {
    let called = 0;
    const run: Run = async () => { called++; return ok(); };
    const r = await importThreads(
      [{ id: "t1", cwd: "/p" }, { id: "nope", cwd: "/p" }, { id: "t2", cwd: "/elsewhere" }],
      [thread({ agentId: "x" }), thread({ id: "t2" })],
      "paseo",
      run,
    );
    assert.equal(called, 0);
    assert.deepEqual(r.map((x) => x.ok), [false, false, false]);
    assert.equal(r[0]?.agentId, "x");
  });
  test("a rename that fails does not undo the import", async () => {
    const run: Run = async (_c, args) => (args[0] === "agent" ? { ok: false, stdout: "", error: "x" } : ok());
    const r = await importThreads([{ id: "t1", cwd: "/p" }], [thread()], "paseo", run);
    assert.deepEqual(r[0], { id: "t1", ok: true, agentId: "new-agent", renamed: false });
  });
  test("no agent id in the output means the import worked but there is nothing to rename", async () => {
    const calls: string[][] = [];
    const run: Run = async (_c, args) => { calls.push(args); return ok("{}"); };
    const r = await importThreads([{ id: "t1", cwd: "/p" }], [thread()], "paseo", run);
    assert.equal(r[0]?.ok, true);
    assert.equal(calls.length, 1);
  });
});

const FULL = { source: "codex", codexProject: "P", codexGroup: "P", codexThread: "t1", codexLastActive: "1" };
const agent = (over: Partial<AgentInfo> = {}): AgentInfo => ({ id: "ag1", title: "标题", labels: { ...FULL }, ...over });

describe("repairNeeds / repairItems", () => {
  test("a complete agent with the Codex title needs nothing", () => {
    assert.deepEqual(repairNeeds(thread(), agent()), { labels: false, title: false });
  });
  test("any missing required label is flagged, a drifting activity time is not", () => {
    assert.equal(repairNeeds(thread(), agent({ labels: {} })).labels, true);
    assert.equal(repairNeeds(thread(), agent({ labels: { ...FULL, codexThread: "" } })).labels, true);
    const noTimes = { source: "codex", codexProject: "P", codexGroup: "P", codexThread: "t1" };
    assert.equal(repairNeeds(thread(), agent({ labels: noTimes })).labels, false);
    assert.equal(repairNeeds(thread(), agent({ labels: { ...FULL, codexLastActive: "999" } })).labels, false);
  });
  test("a different title is flagged", () => {
    assert.equal(repairNeeds(thread(), agent({ title: "别的" })).title, true);
  });
  test("lists only imported threads that need something, missing labels first", () => {
    const agents = new Map([
      ["t1", agent({ title: "改过", labels: { ...FULL } })],
      ["t2", agent({ id: "ag2", labels: {} })],
      ["t3", agent({ id: "ag3" })],
    ]);
    const items = repairItems([thread(), thread({ id: "t2", name: "二" }), thread({ id: "t3" }), thread({ id: "t4" })], agents);
    assert.deepEqual(items.map((i) => [i.threadId, i.labels, i.title]), [["t2", true, true], ["t1", false, true]]);
  });
});

describe("repairThreads", () => {
  const stuck = new Map([["t1", agent({ labels: {}, title: "旧" })]]);
  const fixed = new Map([["t1", agent({ labels: { ...FULL }, title: "标题" })]]);
  const t = [thread()];
  test("writes labels, then reads back and confirms", async () => {
    const calls: string[][] = [];
    let reads = 0;
    const run: Run = async (_c, args) => { calls.push(args); return { ok: true, stdout: "" }; };
    const r = await repairThreads([{ threadId: "t1", fixLabels: true, fixTitle: false }], t, () => (reads++ < 1 ? stuck : fixed), "paseo", run);
    assert.deepEqual(r, [{ threadId: "t1", ok: true }]);
    assert.equal(calls.length, 1);
    assert.ok(calls[0]?.includes("codexThread=t1"));
    assert.ok(!calls[0]?.includes("--name"));
  });
  test("the title is changed only when asked for", async () => {
    const calls: string[][] = [];
    const run: Run = async (_c, args) => { calls.push(args); return { ok: true, stdout: "" }; };
    await repairThreads([{ threadId: "t1", fixLabels: false, fixTitle: true }], t, () => fixed, "paseo", run);
    assert.deepEqual(calls, [["agent", "update", "ag1", "--name", "标题"]]);
  });
  test("a command that succeeds without the change sticking is reported as failed", async () => {
    const run: Run = async () => ({ ok: true, stdout: "" });
    const r = await repairThreads([{ threadId: "t1", fixLabels: true, fixTitle: false }], t, () => stuck, "paseo", run);
    assert.equal(r[0]?.ok, false);
    assert.match(r[0]?.error ?? "", /没有写入/);
    const r2 = await repairThreads([{ threadId: "t1", fixLabels: false, fixTitle: true }], t, () => stuck, "paseo", run);
    assert.match(r2[0]?.error ?? "", /没有改变/);
  });
  test("a failing command is reported and does not stop the next item", async () => {
    const run: Run = async (_c, args) => (args.includes("agent") && args[2] === "ag1" ? { ok: false, stdout: "", error: "boom" } : { ok: true, stdout: "" });
    const agents = new Map([["t1", agent({ labels: {} })], ["t2", agent({ id: "ag2", labels: { ...FULL } })]]);
    const r = await repairThreads([{ threadId: "t1", fixLabels: true, fixTitle: false }, { threadId: "t2", fixLabels: true, fixTitle: false }], [thread(), thread({ id: "t2" })], () => agents, "paseo", run);
    assert.equal(r[0]?.error, "boom");
    assert.equal(r[1]?.ok, true);
  });
  test("a thread that is not imported, or an item with nothing to fix, never reaches paseo", async () => {
    let called = 0;
    const run: Run = async () => { called++; return { ok: true, stdout: "" }; };
    const r = await repairThreads([{ threadId: "zz", fixLabels: true, fixTitle: false }, { threadId: "t1", fixLabels: false, fixTitle: false }], t, () => fixed, "paseo", run);
    assert.equal(called, 0);
    assert.deepEqual(r.map((x) => x.ok), [false, false]);
  });
  test("when the label write fails the title is not attempted", async () => {
    const calls: string[][] = [];
    const run: Run = async (_c, args) => { calls.push(args); return { ok: false, stdout: "", error: "x" }; };
    await repairThreads([{ threadId: "t1", fixLabels: true, fixTitle: true }], t, () => stuck, "paseo", run);
    assert.equal(calls.length, 1);
  });
});

describe("path mappings", () => {
  const row = (over: Record<string, unknown>) => ({ id: "i", name: null, title: "T", cwd: "/old/proj", archived: 0, recency: 1, thread_source: "user", source: "vscode", git_branch: null, ...over });
  const open = async () => fakeDb(COLUMNS, [row({})]);
  const existing = (dirs: string[]): Env => ({ list: () => ["state_5.sqlite"], exists: () => false, isDir: (p) => dirs.includes(p), readState: () => ({}) });
  test("a moved directory is found through the mapping, and the original is kept", async () => {
    const r = await readThreads("/h", new Map(), existing(["/new/proj"]), open, [{ from: "/old", to: "/new" }]);
    assert.equal(r.threads[0]?.cwd, "/old/proj");
    assert.equal(r.threads[0]?.mappedCwd, "/new/proj");
    assert.equal(r.threads[0]?.cwdExists, true);
  });
  test("without a mapping the directory is checked as it is", async () => {
    const r = await readThreads("/h", new Map(), existing(["/new/proj"]), open, []);
    assert.equal(r.threads[0]?.mappedCwd, "/old/proj");
    assert.equal(r.threads[0]?.cwdExists, false);
  });
  test("a mapping to a place that does not exist still leaves it unimportable", async () => {
    const r = await readThreads("/h", new Map(), existing([]), open, [{ from: "/old", to: "/new" }]);
    assert.equal(r.threads[0]?.cwdExists, false);
  });
  test("the git repository name comes from the mapped directory", async () => {
    const env: Env = { list: () => ["state_5.sqlite"], exists: (p) => p === "/new/proj/.git", isDir: () => true, readState: () => ({}) };
    const r = await readThreads("/h", new Map(), env, open, [{ from: "/old", to: "/new" }]);
    assert.equal(r.threads[0]?.group, "proj");
  });
  test("an import goes to the mapped directory", async () => {
    const calls: string[][] = [];
    const run: Run = async (_c, args) => { calls.push(args); return { ok: true, stdout: '{"id":"a"}' }; };
    await importThreads([{ id: "t1", cwd: "/new/proj" }], [thread({ cwd: "/old/proj", mappedCwd: "/new/proj" })], "paseo", run);
    assert.equal(calls[0]?.[5], "/new/proj");
  });
  test("a directory that does not exist is refused before paseo is called", async () => {
    let called = 0;
    const run: Run = async () => { called++; return { ok: true, stdout: "" }; };
    const r = await importThreads([{ id: "t1", cwd: "/p" }], [thread({ cwdExists: false })], "paseo", run);
    assert.equal(called, 0);
    assert.match(r[0]?.error ?? "", /目录不存在/);
  });
  test("applyMap is exposed for the server too", () => {
    assert.equal(applyMap("/old/a", [{ from: "/old", to: "/n" }]), "/n/a");
  });
});

describe("import search UUID matching and already-imported hints", () => {
  const sample: CodexThread[] = [
    {
      id: "01a23283-4b6a-7490-9219-013c15491835",
      name: "分析 Volcano 治理与 Maintainer 计划",
      cwd: "/docs/career",
      mappedCwd: "/docs/career",
      project: "个人职业发展",
      group: "个人职业发展",
      projectAdded: 0,
      recencyMs: 2000,
      branch: "",
      archived: false,
      kind: "user",
      cwdExists: true,
      agentId: "agent-already-imported",
    },
    {
      id: "01a99999-1111-2222-3333-444455556666",
      name: "未导入会话",
      cwd: "/docs/work",
      mappedCwd: "/docs/work",
      project: "工作",
      group: "工作",
      projectAdded: 0,
      recencyMs: 1000,
      branch: "",
      archived: false,
      kind: "user",
      cwdExists: true,
      agentId: null,
    },
  ];

  test("visibleThreads matches by Codex thread UUID", () => {
    const found = visibleThreads(sample, { ...DEFAULT_FILTER, onlyNew: false, query: "01a23283-4b6a" });
    assert.deepEqual(
      found.map((t) => t.id),
      ["01a23283-4b6a-7490-9219-013c15491835"],
    );
  });

  test("hiddenImportedMatchCount reports matches hidden by onlyNew", () => {
    assert.equal(hiddenImportedMatchCount(sample, { ...DEFAULT_FILTER, onlyNew: true, query: "01a23283" }), 1);
    assert.equal(hiddenImportedMatchCount(sample, { ...DEFAULT_FILTER, onlyNew: false, query: "01a23283" }), 0);
    assert.equal(hiddenImportedMatchCount(sample, { ...DEFAULT_FILTER, onlyNew: true, query: "" }), 0);
  });
});
