import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { organizationSchema } from "../shared/organization.ts";
import { planMerge, planRename } from "../client/model/actions.ts";
import { EMPTY_RULES, applyRules } from "../client/model/rules.ts";

const org = organizationSchema.parse({ pinnedProjects: ["A"], hiddenProjects: ["H"], projectOrder: ["A", "B"], hiddenProjectOrder: ["H"] });

describe("planRename", () => {
  test("renames the project and moves its pin, order and hide records with it", () => {
    const plan = planRename(EMPTY_RULES, org, "A", " 新 ", ["A", "B"]);
    assert.ok(!("error" in plan));
    if ("error" in plan) return;
    assert.equal(applyRules("A", plan.rules), "新");
    assert.deepEqual(plan.org.pinnedProjects, ["新"]);
    assert.deepEqual(plan.org.projectOrder, ["新", "B"]);
  });
  test("refuses clashes, blanks and no-ops", () => {
    assert.ok("error" in planRename(EMPTY_RULES, org, "A", "b", ["A", "B"]));
    assert.ok("error" in planRename(EMPTY_RULES, org, "A", "  ", ["A", "B"]));
    assert.ok("error" in planRename(EMPTY_RULES, org, "A", "A", ["A", "B"]));
  });
});

describe("planMerge", () => {
  test("folds the source in and drops its own pin, hide and order records", () => {
    const plan = planMerge(EMPTY_RULES, org, "A", "B");
    assert.equal(applyRules("A", plan.rules), "B");
    assert.deepEqual(plan.org.pinnedProjects, []);
    assert.deepEqual(plan.org.projectOrder, ["B"]);
    assert.deepEqual(plan.org.hiddenProjects, ["H"]);
  });
});
