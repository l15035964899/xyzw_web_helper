import { createHash } from "node:crypto";

function normalizeQuestionKey(question) {
  return String(question || "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .toLowerCase();
}

export class StudyQuestionReviewStore {
  constructor({ dataStore, now = () => new Date() } = {}) {
    this.dataStore = dataStore;
    this.now = now;
  }

  async record({
    question,
    token = null,
    task = null,
    source = "nas",
    error = "",
  }) {
    const originalQuestion = String(question || "").trim();
    if (!originalQuestion) return null;
    const key = normalizeQuestionKey(originalQuestion);
    if (!key) return null;
    const id = createHash("sha256").update(key).digest("hex").slice(0, 32);
    const current =
      (await this.dataStore?.getStudyUnmatchedQuestion?.(id)) || null;
    const at = new Date(this.now()).toISOString();
    const record = {
      id,
      question: originalQuestion,
      normalizedQuestion: key,
      count: Math.max(0, Number(current?.count) || 0) + 1,
      firstSeenAt: current?.firstSeenAt || at,
      lastSeenAt: at,
      tokenId: token?.id ? String(token.id) : current?.tokenId || null,
      tokenName: token?.name || current?.tokenName || null,
      taskId: task?.id ? String(task.id) : current?.taskId || null,
      taskName: task?.name || current?.taskName || null,
      source: String(source || current?.source || "nas"),
      lastError: String(error || ""),
    };
    await this.dataStore?.saveStudyUnmatchedQuestion?.(record);
    return record;
  }

  async list() {
    const records = await this.dataStore?.listStudyUnmatchedQuestions?.();
    return Object.values(records || {}).sort(
      (left, right) =>
        new Date(right.lastSeenAt || 0).getTime() -
        new Date(left.lastSeenAt || 0).getTime(),
    );
  }
}
