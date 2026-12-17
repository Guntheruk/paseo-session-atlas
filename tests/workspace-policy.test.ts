import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { duplicateMessage, duplicateWorkspace, workspacePolicySchema } from "../shared/workspace-policy.ts";

const ws = (id: string, directory: string, kind = "directory") => ({ id, name: "项目", directory, kind });

describe("duplicateWorkspace", () => {
  test("finds the plain workspace of the same directory, ignoring trailing slashes", () => {
    assert.equal(duplicateWorkspace("/p/", [ws("a", "/other"), ws("b", "/p")])?.id, "b");
  });
  test("no workspace for the directory gives null", () => {
    assert.equal(duplicateWorkspace("/p", [ws("a", "/other")]), null);
    assert.equal(duplicateWorkspace("/p", []), null);
  });
  test("a worktree workspace does not count as a duplicate", () => {
    assert.equal(duplicateWorkspace("/p", [ws("w", "/p", "worktree")]), null);
  });
  test("the message names the existing workspace", () => {
    assert.match(duplicateMessage(ws("b", "/p")), /项目/);
  });
});

describe("workspacePolicySchema", () => {
  test("blocking and duplicate-name notifications are off unless asked for", () => {
    const parsed = workspacePolicySchema.parse({});
    assert.equal(parsed.blockDuplicates, false);
    assert.equal(parsed.notifyDuplicateNames, false);
  });
});

import { noticeBody, originalOf, sameNameNoticeBody, sameNameWorkspace } from "../shared/workspace-policy.ts";

describe("originalOf", () => {
  test("finds the other plain workspace of the same directory, never the new one itself", () => {
    const all = [ws("old", "/p"), ws("new", "/p")];
    assert.equal(originalOf({ id: "new", cwd: "/p" }, all)?.id, "old");
    assert.equal(originalOf({ id: "only", cwd: "/p" }, [ws("only", "/p")]), null);
  });
  test("a worktree twin is not an original", () => {
    assert.equal(originalOf({ id: "new", cwd: "/p" }, [ws("w", "/p", "worktree"), ws("new", "/p")]), null);
  });
  test("the notice names the existing workspace", () => {
    assert.match(noticeBody(ws("old", "/p")), /项目/);
  });
});

describe("sameNameWorkspace", () => {
  test("matches another workspace with the same name case-insensitively and ignores self or blanks", () => {
    const all = [
      { id: "w1", name: "MyApp", directory: "/p", kind: "directory" },
      { id: "w2", name: "  myapp ", directory: "/q", kind: "worktree" },
    ];
    assert.equal(sameNameWorkspace({ id: "w2", name: "  myapp " }, all)?.id, "w1");
    assert.equal(sameNameWorkspace({ id: "w1", name: "MyApp" }, [all[0]]), null);
    assert.equal(sameNameWorkspace({ id: "w3", name: "   " }, all), null);
    assert.match(sameNameNoticeBody(all[0]), /MyApp/);
  });
});
