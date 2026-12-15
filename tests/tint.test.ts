import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { tint } from "../client/model/tint.ts";

describe("tint", () => {
  test("reads hex, short hex and rgb colours", () => {
    assert.equal(tint("#ffffff", 0.1, "x"), "rgba(255, 255, 255, 0.1)");
    assert.equal(tint("#000", 0.2, "x"), "rgba(0, 0, 0, 0.2)");
    assert.equal(tint("rgb(10, 20, 30)", 0.5, "x"), "rgba(10, 20, 30, 0.5)");
    assert.equal(tint("rgba(10,20,30,0.9)", 0.5, "x"), "rgba(10, 20, 30, 0.5)");
  });
  test("keeps the fallback for formats it does not understand", () => {
    assert.equal(tint("hsl(0 0% 50%)", 0.1, "fb"), "fb");
  });
});
