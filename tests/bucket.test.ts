import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { bucketByWorkspace, toSession } from "../client/model/model.ts";

const s = (id: string, workspaceId: string | null, workspace: string, at: number) =>
  toSession({ id, workspaceId, lastActivityAt: new Date(at * 86400000).toISOString() }, "P", workspace);

describe("bucketByWorkspace", () => {
  test("keeps incoming order inside a workspace and orders workspaces by newest session", () => {
    const b = bucketByWorkspace([s("a", "w1", "main", 5), s("b", "w2", "work", 9), s("c", "w1", "main", 3), s("d", "w2", "work", 1)]);
    assert.deepEqual(b.map((x) => x.name), ["work", "main"]);
    assert.deepEqual(b[0].items.map((x) => x.id), ["b", "d"]);
    assert.deepEqual(b[1].items.map((x) => x.id), ["a", "c"]);
  });

  test("a single workspace gives a single bucket", () => {
    const b = bucketByWorkspace([s("a", "w1", "P", 1), s("b", "w1", "P", 2)]);
    assert.equal(b.length, 1);
    assert.equal(b[0].items.length, 2);
  });

  test("sessions with no known workspace share one bucket with a readable name", () => {
    const b = bucketByWorkspace([s("a", null, "", 1), s("b", null, "", 2)]);
    assert.equal(b.length, 1);
    assert.equal(b[0].name, "未知 workspace");
  });

  test("equal recency falls back to name order", () => {
    const b = bucketByWorkspace([s("a", "w2", "beta", 4), s("b", "w1", "alpha", 4)]);
    assert.deepEqual(b.map((x) => x.name), ["alpha", "beta"]);
  });

  test("an empty list gives no buckets", () => {
    assert.deepEqual(bucketByWorkspace([]), []);
  });
});

import { summaryKind } from "../client/model/model.ts";

describe("summaryKind", () => {
  test("a failure outranks running, running outranks idle", () => {
    assert.equal(summaryKind(["idle", "running", "error"]), "error");
    assert.equal(summaryKind(["idle", "running", "closed"]), "working");
    assert.equal(summaryKind(["initializing"]), "working");
  });
  test("idle, closed and unknown sessions say nothing", () => {
    assert.equal(summaryKind(["idle", "closed", null, undefined, ""]), "none");
    assert.equal(summaryKind([]), "none");
  });
});
