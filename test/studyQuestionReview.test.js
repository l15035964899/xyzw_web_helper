import assert from "node:assert/strict";
import test from "node:test";
import { StudyQuestionReviewStore } from "../render-backend/lib/studyQuestionReview.js";

test("unmatched study questions are deduplicated and retain their occurrence count", async () => {
  const records = {};
  let now = new Date("2026-12-08T12:00:00.000Z");
  const store = new StudyQuestionReviewStore({
    dataStore: {
      async listStudyUnmatchedQuestions() {
        return { ...records };
      },
      async getStudyUnmatchedQuestion(id) {
        return records[id] || null;
      },
      async saveStudyUnmatchedQuestion(record) {
        records[record.id] = { ...record };
        return { ...record };
      },
    },
    now: () => now,
  });

  const first = await store.record({
    question: "题 目 A？",
    token: { id: "account-a", name: "测试账号" },
    task: { id: "task-a", name: "周常" },
    source: "nas-manual",
  });
  now = new Date("2026-12-08T12:05:00.000Z");
  const second = await store.record({
    question: "题目A?",
    token: { id: "account-b", name: "另一个账号" },
    task: { id: "task-a", name: "周常" },
    source: "nas-cron",
  });

  assert.equal(first.id, second.id);
  assert.equal(second.count, 2);
  assert.equal(second.firstSeenAt, "2026-12-08T12:00:00.000Z");
  assert.equal(second.lastSeenAt, "2026-12-08T12:05:00.000Z");
  assert.equal(second.tokenName, "另一个账号");
  assert.equal((await store.list()).length, 1);
});
