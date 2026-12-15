import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { DIALOG_MAX, DIALOG_MIN, dialogBodyHeight } from "../client/model/dialog-size.ts";

describe("dialogBodyHeight", () => {
  test("is a share of the window in between", () => {
    assert.equal(dialogBodyHeight(700), 420);
  });
  test("never grows past the maximum on a tall window", () => {
    assert.equal(dialogBodyHeight(2000), DIALOG_MAX);
    assert.equal(dialogBodyHeight(800), DIALOG_MAX);
  });
  test("never shrinks below the minimum on a short window", () => {
    assert.equal(dialogBodyHeight(300), DIALOG_MIN);
    assert.equal(dialogBodyHeight(100), DIALOG_MIN);
  });
  test("a window size that is not a usable number gives the minimum", () => {
    for (const bad of [0, -5, NaN, Infinity]) assert.equal(dialogBodyHeight(bad), DIALOG_MIN);
  });
  test("is the same for every call with the same window, so the popup does not move", () => {
    assert.equal(dialogBodyHeight(650), dialogBodyHeight(650));
  });
});
