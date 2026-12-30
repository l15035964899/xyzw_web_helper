import assert from "node:assert/strict";
import test from "node:test";
import { FishMap, PearlMap } from "../src/utils/HeroList.js";

test("captured fish and pearl skill names are mapped", () => {
  assert.equal(FishMap[1122]?.name, "惊雷");
  assert.equal(PearlMap[1033018]?.name, "安澜");
});
