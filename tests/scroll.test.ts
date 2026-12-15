import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { scrollToRow } from "../client/model/scroll.ts";

describe("scrollToRow", () => {
  test("a row that is not drawn yet cannot be scrolled to, so the caller tries again", () => {
    assert.equal(scrollToRow(undefined, {}, () => assert.fail(), 56, true), false);
    assert.equal(scrollToRow(null, {}, () => assert.fail(), 56, false), false);
  });
  test("on the web the row scrolls itself to the middle", () => {
    const calls: unknown[] = [];
    const row = { scrollIntoView: (o: unknown) => calls.push(o) };
    assert.equal(scrollToRow(row, null, () => assert.fail("must not measure"), 56, true), true);
    assert.deepEqual(calls, [{ block: "center", behavior: "smooth" }]);
  });
  test("on a phone the row is measured against the content and the list scrolls to just above it", () => {
    let to = -1;
    const row = { measureLayout: (rel: unknown, ok: (x: number, y: number, w: number, h: number) => void) => { assert.equal(rel, content); ok(0, 400, 100, 30); } };
    const content = {};
    assert.equal(scrollToRow(row, content, (y) => (to = y), 56, false), true);
    assert.equal(to, 344);
  });
  test("a row near the top never scrolls above zero", () => {
    let to = -1;
    scrollToRow({ measureLayout: (_r: unknown, ok: (x: number, y: number, w: number, h: number) => void) => ok(0, 10, 1, 1) }, {}, (y) => (to = y), 56, false);
    assert.equal(to, 0);
  });
  test("a web element without scrollIntoView falls back to measuring", () => {
    let to = -1;
    const row = { measureLayout: (_r: unknown, ok: (x: number, y: number, w: number, h: number) => void) => ok(0, 200, 1, 1) };
    assert.equal(scrollToRow(row, {}, (y) => (to = y), 56, true), true);
    assert.equal(to, 144);
  });
  test("without the content to measure against, a phone row cannot be placed", () => {
    assert.equal(scrollToRow({ measureLayout: () => assert.fail() }, null, () => assert.fail(), 56, false), false);
  });
  test("a row that can do neither cannot be scrolled to", () => {
    assert.equal(scrollToRow({}, {}, () => assert.fail(), 56, false), false);
  });
});
