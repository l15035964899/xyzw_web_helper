import assert from "node:assert/strict";
import test from "node:test";
import { apexScheduleMap } from "../src/utils/apexStageMap.js";
import {
  findNextWarGuessFinalSchedule,
  getWarGuessActivityState,
  getWarGuessCloseSeconds,
} from "../src/utils/warGuessSchedule.js";

const finalDay = () => new Date(2026, 10, 29, 18, 48, 0);

test("war guess opens on the configured Apex stage 10 final day", () => {
  const state = getWarGuessActivityState(finalDay(), apexScheduleMap);
  assert.equal(state.isOpen, true);
  assert.equal(state.schedule?.endDate, "2026/11/29");
  assert.equal(state.tip, "");
});

test("war guess closes five minutes before fightTime instead of lockTime", () => {
  const openState = getWarGuessActivityState(
    new Date(2026, 10, 29, 19, 54, 0),
    apexScheduleMap,
  );
  const closedState = getWarGuessActivityState(
    new Date(2026, 10, 29, 19, 56, 0),
    apexScheduleMap,
  );

  assert.equal(openState.isOpen, true);
  assert.equal(closedState.isOpen, false);
  assert.match(closedState.tip, /已截止（2026\/11\/29 19:55）/);
  assert.equal(
    getWarGuessCloseSeconds({ fightTime: 72000, lockTime: 68400 }),
    71700,
  );
});

test("a non-final day points to the next configured final", () => {
  const now = new Date(2026, 10, 22, 10, 0, 0);
  const state = getWarGuessActivityState(now, apexScheduleMap);
  const next = findNextWarGuessFinalSchedule(now, apexScheduleMap);

  assert.equal(state.isOpen, false);
  assert.equal(next?.endDate, "2026/11/29");
  assert.match(state.tip, /决赛日 2026\/11\/29 19:55 前开放/);
});

test("missing Apex schedules keep the button closed with an explicit tip", () => {
  const state = getWarGuessActivityState(finalDay(), {});
  assert.equal(state.isOpen, false);
  assert.equal(state.schedule, null);
  assert.match(state.tip, /当前没有月赛赛程/);
});
