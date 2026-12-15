import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { startLagProbe } from "../client/model/lag-probe.ts";

describe("startLagProbe", () => {
  test("reports how long the thread was blocked, not the time that passed", async () => {
    const probe = startLagProbe(10);
    const until = Date.now() + 120;
    while (Date.now() < until) {
      // busy-wait: the thread cannot run the timer
    }
    await new Promise((r) => setTimeout(r, 30));
    const lag = probe.stop();
    assert.ok(lag >= 80 && lag < 400, `lag was ${lag}`);
  });

  test("a free thread reports almost nothing", async () => {
    const probe = startLagProbe(10);
    await new Promise((r) => setTimeout(r, 100));
    assert.ok(probe.stop() < 60);
  });
});
