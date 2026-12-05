import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateWeeklyActivityState,
  normalizeWeeklyActivityConfig,
} from "../src/utils/weeklyActivity.js";

const SHANGHAI = "+08:00";

function at(value) {
  return new Date(`${value}${SHANGHAI}`);
}

test("weekly activity opens Friday noon and the Black Market tower starts climbing", () => {
  const before = calculateWeeklyActivityState(at("2026-12-04T11:59:59.999"));
  assert.equal(before.activityPhase, "gap");
  assert.equal(before.weekKey, "none");
  assert.equal(before.slotWeekKey, "black_market");
  assert.equal(before.towerPhase, "closed");
  assert.equal(before.canClimbWeirdTower, false);

  const open = calculateWeeklyActivityState(at("2026-12-04T12:00:00.000"));
  assert.equal(open.activityPhase, "active");
  assert.equal(open.weekKey, "black_market");
  assert.equal(open.weekLabel, "江湖黑市");
  assert.equal(open.towerPhase, "climb");
  assert.equal(open.canClimbWeirdTower, true);
  assert.equal(open.canMaintainWeirdTower, true);
});

test("Black Market climbing closes at Friday midnight and aftercare stays open", () => {
  const lastClimb = calculateWeeklyActivityState(at("2026-12-10T23:59:59.999"));
  assert.equal(lastClimb.towerPhase, "climb");
  assert.equal(lastClimb.canClimbWeirdTower, true);

  const aftercareStart = calculateWeeklyActivityState(
    at("2026-12-11T00:00:00.000"),
  );
  assert.equal(aftercareStart.activityPhase, "gap");
  assert.equal(aftercareStart.weekKey, "none");
  assert.equal(aftercareStart.slotWeekKey, "recruit");
  assert.equal(aftercareStart.previousWeekKey, "black_market");
  assert.equal(aftercareStart.towerPhase, "aftercare");
  assert.equal(aftercareStart.towerWeekLabel, "江湖黑市");
  assert.equal(aftercareStart.canClimbWeirdTower, false);
  assert.equal(aftercareStart.canMaintainWeirdTower, true);
  assert.equal(
    aftercareStart.towerMaintenanceEndAt,
    new Date("2026-12-11T12:00:00+08:00").toISOString(),
  );

  const lastAftercare = calculateWeeklyActivityState(
    at("2026-12-11T11:59:59.999"),
  );
  assert.equal(lastAftercare.towerPhase, "aftercare");
  assert.equal(lastAftercare.canMaintainWeirdTower, true);

  const closed = calculateWeeklyActivityState(at("2026-12-11T12:00:00.000"));
  assert.equal(closed.activityPhase, "active");
  assert.equal(closed.weekKey, "recruit");
  assert.equal(closed.towerPhase, "closed");
  assert.equal(closed.canClimbWeirdTower, false);
  assert.equal(closed.canMaintainWeirdTower, false);
});

test("three-week rotation remains stable across month and year boundaries", () => {
  assert.equal(
    calculateWeeklyActivityState(at("2026-12-25T12:00:00")).weekKey,
    "black_market",
  );
  const newYear = calculateWeeklyActivityState(at("2027-01-01T12:00:00"));
  assert.equal(newYear.weekKey, "recruit");
  assert.equal(newYear.slotWeekKey, "recruit");
  const nextBox = calculateWeeklyActivityState(at("2027-01-08T12:00:00"));
  assert.equal(nextBox.weekKey, "box");
});

test("configuration can be reordered around its anchor week", () => {
  const config = normalizeWeeklyActivityConfig({
    anchorAt: "2026-12-04T00:00:00+08:00",
    anchorWeek: "box",
    rotation: ["recruit", "box", "black_market"],
  });
  assert.deepEqual(config.rotation, ["box", "black_market", "recruit"]);
  assert.equal(
    calculateWeeklyActivityState(at("2026-12-04T12:00:00"), config).weekKey,
    "box",
  );
});

test("calculations also work before the configured anchor", () => {
  const previous = calculateWeeklyActivityState(at("2026-11-27T12:00:00"));
  assert.equal(previous.weekKey, "box");
  assert.equal(previous.towerPhase, "closed");
});
