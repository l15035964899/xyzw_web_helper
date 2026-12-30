import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [lineupCard, executor, snapshot, planner] = await Promise.all([
  readFile(
    new URL("../src/components/cards/Unlimitedlineup.vue", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../src/utils/lineup/lineupExecutor.js", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../src/utils/lineup/lineupSnapshot.js", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../src/utils/lineup/lineupPlanner.js", import.meta.url),
    "utf8",
  ),
]);

test("saved lineup apply uses the browser executor with progress, timing, and log export", () => {
  assert.doesNotMatch(lineupCard, /LineupCloudOptimizer/);
  assert.match(lineupCard, /@click\.stop="applyLineup\(lineup\)"/);
  assert.match(lineupCard, /new LineupExecutor/);
  assert.match(lineupCard, /new LineupRunStore/);
  assert.match(lineupCard, /buildFullLineupPreset/);
  assert.match(lineupCard, /<NProgress/);
  assert.match(lineupCard, /applyElapsedTimer/);
  assert.match(lineupCard, /formatApplyElapsed/);
  assert.match(lineupCard, /saveLastApplyLog/);
  assert.match(lineupCard, /downloadLineupLog/);
  assert.match(lineupCard, /commandDelayMs: 160/);
  assert.match(lineupCard, /const applyLegacyLineup/);
});

test("lineup reference modules have no Node-only crypto dependencies", () => {
  for (const source of [executor, snapshot, planner]) {
    assert.doesNotMatch(source, /node:crypto|createHash\(/);
  }
});
