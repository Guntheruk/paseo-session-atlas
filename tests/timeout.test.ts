import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { withTimeout } from "../client/model/timeout.ts";

describe("withTimeout", () => {
  test("passes through a result that arrives in time", async () => {
    assert.equal(await withTimeout(Promise.resolve(7), 100, "slow"), 7);
  });
  test("passes through an error that arrives in time", async () => {
    await assert.rejects(() => withTimeout(Promise.reject(new Error("boom")), 100, "slow"), /boom/);
  });
  test("gives up on work that never settles", async () => {
    await assert.rejects(() => withTimeout(new Promise<never>(() => undefined), 20, "加载超时"), /加载超时/);
  });
});
