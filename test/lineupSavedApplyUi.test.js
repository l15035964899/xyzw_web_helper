import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [lineupCard, server] = await Promise.all([
  readFile(
    new URL("../src/components/cards/Unlimitedlineup.vue", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../render-backend/server.js", import.meta.url), "utf8"),
]);

test("saved lineup apply uses the server alignment transaction with progress and timing", () => {
  assert.doesNotMatch(lineupCard, /LineupCloudOptimizer/);
  assert.match(lineupCard, /@click\.stop="applyLineup\(lineup\)"/);
  assert.match(lineupCard, /previewLineupAlignment/);
  assert.match(lineupCard, /executeLineupAlignment/);
  assert.match(lineupCard, /listLineupRuns/);
  assert.match(lineupCard, /<NProgress/);
  assert.match(lineupCard, /applyElapsedTimer/);
  assert.match(lineupCard, /formatApplyElapsed/);
  assert.match(lineupCard, /const applyLegacyLineup/);
  assert.match(server, /actionCount: Array\.isArray\(actions\)/);
  assert.match(server, /plannedActionCount: Array\.isArray\(initialPreview\?\.actions\)/);
});
