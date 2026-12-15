import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DEFAULT_SCRATCH, scratchError, scratchPath } from "../shared/scratch.ts";

describe("scratchPath", () => {
  test("empty falls back to the neutral default, with ~ expanded", () => {
    assert.equal(scratchPath("", "/Users/k"), "/Users/k/Documents/Agents/scratch");
    assert.equal(scratchPath("  ", "/Users/k"), "/Users/k/Documents/Agents/scratch");
    assert.equal(DEFAULT_SCRATCH.startsWith("~/"), true);
  });
  test("an absolute path is kept and loses trailing slashes", () => {
    assert.equal(scratchPath("/data/scratch//", "/h"), "/data/scratch");
  });
  test("~ and ~/x expand to the home directory", () => {
    assert.equal(scratchPath("~", "/h"), "/h");
    assert.equal(scratchPath("~/tmp/s", "/h"), "/h/tmp/s");
  });
});

describe("scratchError", () => {
  test("accepts empty, absolute and ~ paths", () => {
    assert.equal(scratchError(""), null);
    assert.equal(scratchError("/a/b"), null);
    assert.equal(scratchError("~/a"), null);
  });
  test("refuses relative paths and line breaks", () => {
    assert.match(scratchError("rel/path") ?? "", /开头/);
    assert.match(scratchError("/a\nb") ?? "", /换行/);
  });
});
