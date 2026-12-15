import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NO_PROJECT } from "../client/model/model.ts";
import {
  EMPTY_RULES,
  addAlias,
  addRoot,
  aliasError,
  aliasesOf,
  applyRules,
  baseName,
  isNotProject,
  mergeProject,
  removeAlias,
  removeRoot,
  renameError,
  renameInList,
  renameProject,
  rootError,
  rootsOf,
  setNotProject,
} from "../client/model/rules.ts";

describe("rename", () => {
  test("shows the new name and keeps the original reachable", () => {
    const r = renameProject(EMPTY_RULES, "PT-002", "产品试验");
    assert.equal(applyRules("PT-002", r), "产品试验");
    assert.equal(baseName("产品试验", r), "PT-002");
  });
  test("renaming again follows the original, not the previous display name", () => {
    const r = renameProject(renameProject(EMPTY_RULES, "PT-002", "A"), "A", "B");
    assert.deepEqual(r.renames, { "PT-002": "B" });
  });
  test("renaming back to the original name drops the rule", () => {
    const r = renameProject(renameProject(EMPTY_RULES, "PT-002", "A"), "A", "PT-002");
    assert.deepEqual(r.renames, {});
  });
  test("validation", () => {
    const names = ["环境配置", "PT-002"];
    assert.match(renameError("  ", "x", names) ?? "", /不能为空/);
    assert.match(renameError("pt_002", "环境配置", names) ?? "", /合并/);
    assert.match(renameError(NO_PROJECT, "x", names) ?? "", /保留/);
    assert.equal(renameError("环境配置", "环境配置", names), null);
    assert.equal(renameError("新名字", "环境配置", names), null);
  });
});

describe("merge and aliases", () => {
  test("a merged project's sessions land in the target, matched ignoring case and - _", () => {
    const r = mergeProject(EMPTY_RULES, "pt_two", "PT-002");
    assert.equal(applyRules("pt_two", r), "PT-002");
    assert.equal(applyRules("PT_TWO", r), "PT-002");
    assert.equal(applyRules("PT-002", r), "PT-002");
  });
  test("merging into a renamed project resolves to its display name", () => {
    const named = renameProject(EMPTY_RULES, "PT-002", "产品试验");
    const r = mergeProject(named, "pt-two", "产品试验");
    assert.equal(applyRules("pt-two", r), "产品试验");
  });
  test("aliases that pointed at the merged project follow it", () => {
    let r = addAlias(EMPTY_RULES, "B", "bee");
    r = mergeProject(r, "B", "A");
    assert.equal(applyRules("bee", r), "A");
  });
  test("merging a project into itself changes nothing", () => {
    assert.equal(mergeProject(EMPTY_RULES, "A", "A"), EMPTY_RULES);
  });
  test("an alias maps a name to its project and can be removed", () => {
    const r = addAlias(EMPTY_RULES, "PT-002", "pt_two");
    assert.deepEqual(aliasesOf(r, "PT-002"), ["pttwo"]);
    assert.equal(applyRules("Pt-Two", r), "PT-002");
    assert.equal(applyRules("Pt-Two", removeAlias(r, "pt_two")), "Pt-Two");
  });
  test("alias validation", () => {
    const r = addAlias(EMPTY_RULES, "A", "x");
    assert.match(aliasError("", "B", ["A", "B"], r) ?? "", /不能为空/);
    assert.match(aliasError("b", "B", ["A", "B"], r) ?? "", /相同/);
    assert.match(aliasError("a", "B", ["A", "B"], r) ?? "", /合并/);
    assert.match(aliasError("X", "B", ["A", "B"], r) ?? "", /属于/);
    assert.equal(aliasError("new", "B", ["A", "B"], r), null);
  });
  test("a circular alias chain stops instead of looping", () => {
    const r = { ...EMPTY_RULES, aliases: { a: "b", b: "a" } };
    assert.equal(typeof applyRules("a", r), "string");
  });
});

describe("not a project", () => {
  test("its sessions fall to the no-project group", () => {
    const r = setNotProject(EMPTY_RULES, "hermes-feishu", true);
    assert.equal(applyRules("hermes-feishu", r), NO_PROJECT);
    assert.equal(isNotProject(r, "hermes-feishu"), true);
    assert.equal(applyRules("hermes-feishu", setNotProject(r, "hermes-feishu", false)), "hermes-feishu");
  });
  test("works for a renamed project", () => {
    const named = renameProject(EMPTY_RULES, "x", "渠道");
    assert.equal(applyRules("x", setNotProject(named, "渠道", true)), NO_PROJECT);
  });
});

describe("roots", () => {
  test("added per project, removable, with validation", () => {
    const r = addRoot(EMPTY_RULES, "PT-002", "/a/b/");
    assert.deepEqual(rootsOf(r, "PT-002"), ["/a/b"]);
    assert.match(rootError("rel/path", r) ?? "", /绝对路径/);
    assert.match(rootError("/a/b", r) ?? "", /已经添加/);
    assert.equal(rootError("/c", r), null);
    assert.deepEqual(removeRoot(r, "/a/b").roots, []);
  });
});

describe("renameInList", () => {
  test("replaces the title and never duplicates it", () => {
    assert.deepEqual(renameInList(["A", "B", "C"], "B", "X"), ["A", "X", "C"]);
    assert.deepEqual(renameInList(["A", "B"], "B", "A"), ["A"]);
    assert.deepEqual(renameInList([], "B", "X"), []);
  });
});

import { clearMove, moveSession, movedTo } from "../client/model/rules.ts";

describe("moving a session by hand", () => {
  test("shows the target under its display name and can be cleared", () => {
    const named = renameProject(EMPTY_RULES, "PT-002", "产品试验");
    const r = moveSession(named, "s1", "产品试验");
    assert.equal(movedTo(r, "s1"), "产品试验");
    assert.equal(movedTo(r, "other"), null);
    assert.equal(movedTo(clearMove(r, "s1"), "s1"), null);
  });
  test("a rename after the move still applies", () => {
    const r = renameProject(moveSession(EMPTY_RULES, "s1", "A"), "A", "B");
    assert.equal(movedTo(r, "s1"), "B");
  });
  test("merging the target project retargets the move", () => {
    const r = mergeProject(moveSession(EMPTY_RULES, "s1", "A"), "A", "B");
    assert.equal(movedTo(r, "s1"), "B");
  });
});

import { notProjectNames, pruneMoves, renamedProjects, restoreName, ruleCount } from "../client/model/rules.ts";

describe("rule overview helpers", () => {
  test("lists renames and restores the original name", () => {
    const r = renameProject(EMPTY_RULES, "PT-002", "产品试验");
    assert.deepEqual(renamedProjects(r), [["PT-002", "产品试验"]]);
    assert.equal(applyRules("PT-002", restoreName(r, "PT-002")), "PT-002");
  });
  test("not-a-project entries show the name they have now, and can be undone", () => {
    const r = setNotProject(renameProject(EMPTY_RULES, "x", "渠道"), "渠道", true);
    assert.deepEqual(notProjectNames(r), ["渠道"]);
    assert.deepEqual(notProjectNames(setNotProject(r, "渠道", false)), []);
  });
  test("pruneMoves removes moves of vanished sessions only", () => {
    let r = moveSession(moveSession(EMPTY_RULES, "a", "P"), "b", "P");
    const pruned = pruneMoves(r, new Set(["a"]));
    assert.equal(pruned.removed, 1);
    assert.deepEqual(Object.keys(pruned.rules.moves), ["a"]);
    assert.equal(pruneMoves(r, new Set(["a", "b"])).removed, 0);
  });
  test("ruleCount adds up every kind", () => {
    let r = renameProject(EMPTY_RULES, "A", "B");
    r = addAlias(r, "B", "bee");
    r = setNotProject(r, "C", true);
    r = addRoot(r, "B", "/p");
    r = moveSession(r, "s", "B");
    assert.equal(ruleCount(r), 5);
    assert.equal(ruleCount(EMPTY_RULES), 0);
  });
});
