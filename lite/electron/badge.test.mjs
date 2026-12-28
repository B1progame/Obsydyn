import { test } from "node:test";
import assert from "node:assert/strict";
import { badge } from "./badge.mjs";

test("the unread dot: a picture of the right size, nine and more differ", () => {
  for (const n of [1, 9, 10, 999]) assert.equal(badge(n).length, 32 * 32 * 4);
  assert.notDeepEqual(badge(1), badge(2));
  assert.deepEqual(badge(10), badge(999));
});
