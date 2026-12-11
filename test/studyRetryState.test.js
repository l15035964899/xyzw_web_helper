import assert from "node:assert/strict";
import test from "node:test";
import {
  getShanghaiDateKey,
  getShanghaiWeekKey,
  StudyRetryStateStore,
} from "../render-backend/lib/studyRetryState.js";

function createStateStore(now) {
  const records = {};
  const dataStore = {
    async listStudyRetryStates() {
      return { ...records };
    },
    async getStudyRetryState(tokenId) {
      return records[String(tokenId)] || null;
    },
    async saveStudyRetryState(state) {
      records[state.tokenId] = { ...state };
      return { ...state };
    },
  };
  return {
    records,
    store: new StudyRetryStateStore({ dataStore, now }),
  };
}

test("study retry state tracks attempts without a software daily limit", async () => {
  const monday = new Date("2026-12-07T00:00:00.000Z");
  const { store } = createStateStore(() => monday);
  const token = { id: "account-a", name: "测试账号" };
  const session = await store.sessionForToken(token);

  for (let attempt = 1; attempt <= 5; attempt += 1) {
    const reservation = await session.reserveAttempt();
    assert.equal(reservation.allowed, true);
    assert.equal(reservation.attemptNumber, attempt);
    await session.recordAttempt({
      completed: false,
      maxCorrectNum: 2,
    });
  }

  const sixth = await session.reserveAttempt();
  assert.equal(sixth.allowed, true);
  assert.equal(sixth.attemptNumber, 6);
  const status = await session.status();
  assert.equal(status.attemptsToday, 6);
  assert.equal(status.status, "running");
});

test("game-exhausted state waits for the next day and then resets", async () => {
  let now = new Date("2026-12-07T00:00:00.000Z");
  const { store, records } = createStateStore(() => now);
  const token = { id: "account-a", name: "测试账号" };
  const mondaySession = await store.sessionForToken(token);
  await mondaySession.reserveAttempt();
  await mondaySession.recordAttempt({
    completed: false,
    maxCorrectNum: 3,
  });
  const deferred = await mondaySession.deferToNextDay(
    "[3100080] 今日答题次数已用完",
  );
  assert.equal(deferred.nextAttemptDate, "2026-12-08");
  assert.deepEqual(await store.listDue(now), []);

  now = new Date("2026-12-08T00:00:00.000Z");
  const nextDaySession = await store.sessionForToken(token);
  const nextDayStatus = await nextDaySession.status();
  assert.equal(nextDayStatus.attemptsToday, 0);
  assert.deepEqual(
    (await store.listDue(now)).map((record) => record.tokenId),
    ["account-a"],
  );

  const reservation = await nextDaySession.reserveAttempt();
  assert.equal(reservation.attemptNumber, 1);
  const completed = await nextDaySession.recordAttempt({
    completed: true,
    maxCorrectNum: 10,
  });
  assert.equal(completed.status, "completed");
  assert.equal(completed.nextAttemptDate, null);
  assert.deepEqual(await store.listDue(now), []);
  assert.equal(records["account-a"].completedWeekKey, getShanghaiWeekKey(now));
});

test("study retry state excludes stale weeks from the next-day queue", async () => {
  const monday = new Date("2026-12-07T00:00:00.000Z");
  const { store } = createStateStore(() => monday);
  const token = { id: "account-a", name: "测试账号" };
  const session = await store.sessionForToken(token);
  await session.reserveAttempt();
  await session.recordAttempt({ completed: false, maxCorrectNum: 4 });

  const nextWeek = new Date("2026-12-14T00:00:00.000Z");
  const stale = await store.get(token, nextWeek);
  assert.equal(stale.stale, true);
  assert.equal(stale.attemptsToday, 0);
  assert.deepEqual(await store.listDue(nextWeek), []);
  assert.equal(getShanghaiDateKey(monday), "2026-12-07");
});

test("existing games-exhausted state migrates to tomorrow without another call", async () => {
  const today = new Date("2026-12-08T00:00:00.000Z");
  const records = {
    "account-a": {
      tokenId: "account-a",
      tokenName: "测试账号",
      weekKey: "2026-12-07",
      attemptDate: "2026-12-08",
      attemptsToday: 1,
      maxCorrectNum: 0,
      status: "pending",
      nextAttemptDate: "2026-12-08",
      lastError: "[3100080] 今日答题次数已用完",
    },
  };
  const store = new StudyRetryStateStore({
    dataStore: {
      async listStudyRetryStates() {
        return { ...records };
      },
      async getStudyRetryState(tokenId) {
        return records[String(tokenId)] || null;
      },
      async saveStudyRetryState(state) {
        records[state.tokenId] = { ...state };
        return { ...state };
      },
    },
    now: () => today,
  });

  const status = await store.get({ id: "account-a", name: "测试账号" }, today);
  assert.equal(status.status, "waiting-next-day");
  assert.equal(status.nextAttemptDate, "2026-12-09");
  assert.deepEqual(await store.listDue(today), []);
});
