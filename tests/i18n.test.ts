import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { en, zhCN } from "../client/i18n-resources.ts";

function flatten(obj: Record<string, unknown>, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${key}` : key;
    if (typeof value === "string") out[full] = value;
    else if (value && typeof value === "object") Object.assign(out, flatten(value as Record<string, unknown>, full));
  }
  return out;
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)].map((m) => m[1]).sort();
}

describe("i18n resources", () => {
  test("en and zh-CN have identical keys, non-empty values, and matching placeholders", () => {
    const enFlat = flatten(en as unknown as Record<string, unknown>);
    const zhFlat = flatten(zhCN as unknown as Record<string, unknown>);

    assert.deepEqual(Object.keys(zhFlat).sort(), Object.keys(enFlat).sort());
    for (const [key, enVal] of Object.entries(enFlat)) {
      const zhVal = zhFlat[key];
      assert.ok(enVal.trim().length > 0, `en.${key} must not be empty`);
      assert.ok(zhVal.trim().length > 0, `zh-CN.${key} must not be empty`);
      assert.deepEqual(placeholders(zhVal), placeholders(enVal), `placeholders mismatch at ${key}`);
    }
  });
});
