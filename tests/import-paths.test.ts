import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addMap, applyMap, importPathsSchema, mapError, removeMap } from "../shared/import-paths.ts";

describe("applyMap", () => {
  const maps = [{ from: "/old/work", to: "/new/work" }];
  test("replaces a matching prefix and keeps the rest of the path", () => {
    assert.equal(applyMap("/old/work/proj/sub", maps), "/new/work/proj/sub");
    assert.equal(applyMap("/old/work", maps), "/new/work");
  });
  test("only whole path segments match", () => {
    assert.equal(applyMap("/old/workshop/x", maps), "/old/workshop/x");
    assert.equal(applyMap("/old", maps), "/old");
  });
  test("trailing slashes on either side do not matter", () => {
    assert.equal(applyMap("/old/work/p/", [{ from: "/old/work/", to: "/new/work/" }]), "/new/work/p");
  });
  test("the longest matching prefix wins, whatever the order", () => {
    const both = [{ from: "/old", to: "/a" }, { from: "/old/work", to: "/b" }];
    assert.equal(applyMap("/old/work/x", both), "/b/x");
    assert.equal(applyMap("/old/work/x", [...both].reverse()), "/b/x");
    assert.equal(applyMap("/old/other", both), "/a/other");
  });
  test("no mappings or no match leaves the path alone", () => {
    assert.equal(applyMap("/p", []), "/p");
    assert.equal(applyMap("/p", maps), "/p");
  });
  test("a mapping from the root moves everything", () => {
    assert.equal(applyMap("/a/b", [{ from: "/", to: "/mnt" }]), "/mnt/a/b");
  });
});

describe("mapError", () => {
  test("accepts two different absolute paths", () => {
    assert.equal(mapError("/old", "/new", []), null);
  });
  test("rejects relative, identical, multi-line and duplicate-source paths", () => {
    assert.match(mapError("old", "/new", []) ?? "", /开头/);
    assert.match(mapError("/old", "new", []) ?? "", /开头/);
    assert.match(mapError("/a", "/a/", []) ?? "", /相同/);
    assert.match(mapError("/a\nb", "/c", []) ?? "", /开头|换行/);
    assert.match(mapError("/old/", "/new", [{ from: "/old", to: "/x" }]) ?? "", /已经有映射/);
  });
});

describe("addMap / removeMap / schema", () => {
  test("adds a trimmed, slash-less entry without touching the original list", () => {
    const base = [{ from: "/a", to: "/b" }];
    assert.deepEqual(addMap(base, " /c/ ", "/d/"), [{ from: "/a", to: "/b" }, { from: "/c", to: "/d" }]);
    assert.equal(base.length, 1);
  });
  test("removes by its source path", () => {
    assert.deepEqual(removeMap([{ from: "/a", to: "/b" }, { from: "/c", to: "/d" }], "/a"), [{ from: "/c", to: "/d" }]);
  });
  test("an empty stored document reads as no mappings", () => {
    assert.deepEqual(importPathsSchema.parse({}), { maps: [] });
  });
});
