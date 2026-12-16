import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { OTHER } from "../client/model/model.ts";
import { buildRegistry, normalizeName, resolveGroup, type ResolveInput } from "../client/model/resolve.ts";

const ENV = "/Users/alice/work/dev-setup";
const PT = "/Users/alice/work/demo-app";
const PT_REPO = "/Volumes/workspace/code/github.com/example-org/pt-002";

const imported = (group: string, cwd: string): ResolveInput => ({ labels: { codexGroup: group }, cwd });
const registry = buildRegistry([imported("DevSetup", ENV), imported("PT-002", PT), imported("Plan-002", "/x/Plan-002")]);

describe("normalizeName", () => {
  test("ignores case, hyphens, underscores and spaces", () => {
    assert.equal(normalizeName("PT-002"), normalizeName("pt_002"));
    assert.equal(normalizeName("Plan 002"), normalizeName("plan-002"));
    assert.notEqual(normalizeName("PT-002"), normalizeName("PT-003"));
  });
});

describe("buildRegistry", () => {
  test("collects canonical names and roots from labelled sessions only", () => {
    const r = buildRegistry([imported("A", "/a"), { cwd: "/unlabelled" }, imported("a", "/a2")]);
    assert.equal(r.names.get("a"), "A");
    assert.deepEqual(r.roots.map((x) => x.path).sort(), ["/a", "/a2"]);
    assert.ok(r.roots.every((x) => x.name === "A"));
  });
});

describe("resolveGroup", () => {
  test("an explicit label always wins", () => {
    const g = resolveGroup({ labels: { codexGroup: "手动项目" }, cwd: ENV, workspace: { projectName: "pt-002", projectRoot: PT_REPO } }, registry);
    assert.equal(g, "手动项目");
  });

  test("case 1: unlabelled session whose directory is a project root", () => {
    assert.equal(resolveGroup({ labels: {}, cwd: ENV }, registry), "DevSetup");
    assert.equal(resolveGroup({ labels: {}, cwd: ENV, workspace: { projectName: "DevSetup", projectRoot: ENV } }, registry), "DevSetup");
  });

  test("case 2: git repo pt-002 matches Codex project PT-002 by normalised name", () => {
    const input = { labels: {}, cwd: PT_REPO, workspace: { projectName: "pt-002", projectRoot: PT_REPO } };
    assert.equal(resolveGroup(input, registry), "PT-002");
    assert.equal(resolveGroup({ labels: {}, cwd: PT_REPO }, registry), "PT-002");
  });

  test("case 3: a session created with + in an existing tab follows its workspace's project", () => {
    const input = { labels: {}, cwd: `${ENV}/some/sub/dir`, workspace: { projectName: "DevSetup", projectRoot: ENV } };
    assert.equal(resolveGroup(input, registry), "DevSetup");
  });

  test("a worktree resolves through its source project, not its own directory", () => {
    const input = { labels: {}, cwd: "/wt/feature-x", workspace: { projectName: "PT-002", projectRoot: PT } };
    assert.equal(resolveGroup(input, registry), "PT-002");
  });

  test("the longest matching root wins", () => {
    const r = buildRegistry([imported("Outer", "/p"), imported("Inner", "/p/inner")]);
    assert.equal(resolveGroup({ cwd: "/p/inner/deep" }, r), "Inner");
    assert.equal(resolveGroup({ cwd: "/p/other" }, r), "Outer");
  });

  test("a root is not matched by a sibling that merely shares its prefix", () => {
    const r = buildRegistry([imported("A", "/p/app")]);
    assert.equal(resolveGroup({ cwd: "/p/app-two" }, r), OTHER);
  });

  test("a workspace project the registry does not know keeps the Paseo project name", () => {
    const input = { labels: {}, cwd: "/n/new-thing", workspace: { projectName: "new-thing", projectRoot: "/n/new-thing" } };
    assert.equal(resolveGroup(input, registry), "new-thing");
  });

  test("nothing known and no workspace falls back to other", () => {
    assert.equal(resolveGroup({ labels: null, cwd: "/nowhere" }, registry), OTHER);
    assert.equal(resolveGroup({}, registry), OTHER);
  });

  test("trailing slashes do not break matching", () => {
    assert.equal(resolveGroup({ cwd: ENV + "/" }, registry), "DevSetup");
  });
});

import { parseCodexProjects } from "../shared/codex-projects.ts";

describe("Codex project list", () => {
  const state = {
    "local-projects": {
      a: { id: "1", name: "Alpha-Docs", rootPaths: ["/d/Alpha-Docs", "/w/notes-repo", "/w/notes-repo.worktrees"] },
      b: { id: "2", name: " PT-002 ", rootPaths: ["/d/PT-002"] },
      c: { name: "", rootPaths: ["/x"] },
      d: { rootPaths: ["/y"] },
    },
  };

  test("reads names and every root, skipping malformed entries", () => {
    const projects = parseCodexProjects(state);
    assert.deepEqual(projects.map((p) => p.name), ["Alpha-Docs", "PT-002"]);
    assert.equal(projects[0].roots.length, 3);
  });

  test("an unexpected file shape gives no projects instead of throwing", () => {
    assert.deepEqual(parseCodexProjects(null), []);
    assert.deepEqual(parseCodexProjects({ "local-projects": 5 }), []);
    assert.deepEqual(parseCodexProjects({}), []);
    assert.deepEqual(parseCodexProjects({ "local-projects": { a: { name: "A", rootPaths: [1, "/ok", ""] } } }), [{ name: "A", roots: ["/ok"] }]);
  });

  test("a session in a project's second or third root resolves to that project", () => {
    const reg = buildRegistry([], parseCodexProjects(state));
    assert.equal(resolveGroup({ cwd: "/w/notes-repo/docs" }, reg), "Alpha-Docs");
    assert.equal(resolveGroup({ cwd: "/w/notes-repo.worktrees/x" }, reg), "Alpha-Docs");
    assert.equal(resolveGroup({ cwd: "/d/pt_002" }, reg), "PT-002");
  });

  test("a Codex project with no labelled session is still a known name", () => {
    const reg = buildRegistry([], parseCodexProjects(state));
    assert.equal(resolveGroup({ workspace: { projectName: "pt-002", projectRoot: "/elsewhere/pt-002" } }, reg), "PT-002");
  });
});

describe("scratch directory", () => {
  const reg = buildRegistry([], []);
  test("sessions started in the scratch directory belong to no project", () => {
    assert.equal(resolveGroup({ cwd: "/s/scratch/work", scratch: "/s/scratch" }, reg), "(无项目)");
    assert.equal(resolveGroup({ cwd: "/x", workspace: { projectName: "scratch", projectRoot: "/s/scratch", directory: "/s/scratch" }, scratch: "/s/scratch" }, reg), "(无项目)");
  });
  test("a label still wins, and a sibling directory is not the scratch directory", () => {
    assert.equal(resolveGroup({ labels: { codexGroup: "P" }, cwd: "/s/scratch", scratch: "/s/scratch" }, reg), "P");
    assert.equal(resolveGroup({ cwd: "/s/scratch-two", scratch: "/s/scratch" }, reg), OTHER);
  });
});
