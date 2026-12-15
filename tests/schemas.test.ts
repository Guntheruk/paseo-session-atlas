import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { settingsSchema } from "../shared/preferences.ts";
import { registrySchema } from "../shared/registry.ts";
import { sessionCacheSchema } from "../shared/session-cache.ts";

describe("shared settings schemas", () => {
  test("preferences schema fills sensible defaults for an empty object", () => {
    const parsed = settingsSchema.parse({});
    assert.deepEqual(parsed.collapsed, []);
    assert.deepEqual(parsed.expanded, []);
    assert.deepEqual(parsed.zonesCollapsed, ["hidden"]);
    assert.equal(parsed.showWorkspaces, false);
    assert.equal(parsed.showTimings, false);
    assert.equal(parsed.zoneSize, 15);
    assert.equal(parsed.projectSize, 12);
    assert.equal(parsed.sessionSize, 12);
    assert.equal(parsed.projectSort, "recent");
    assert.equal(parsed.projectSessionSort, "activity");
  });

  test("registry schema defaults all rule collections to empty", () => {
    const parsed = registrySchema.parse({});
    assert.deepEqual(parsed, {
      renames: {},
      aliases: {},
      notProject: [],
      roots: [],
      moves: {},
    });
  });

  test("session cache schema defaults json to empty string", () => {
    assert.deepEqual(sessionCacheSchema.parse({}), { json: "" });
  });
});
