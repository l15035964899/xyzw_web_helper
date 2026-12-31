import {
  CLEANUP_STAGES,
  createCleanupPlan,
  createPositionPlan,
  createPreview,
  createResearchPlan,
  finalVerification,
} from "./lineupPlanner.js";
import { buildSwapPlan, extractAnchors } from "./lineupPolicy.js";
import {
  buildRestoreTarget,
  bundleCoreFingerprint,
  bundleFullFingerprint,
  normalizeRoleInfo,
  normalizeTargetPreset,
  redactRoleForLog,
  stableStringify,
} from "./lineupSnapshot.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createRunId() {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
    const value = Math.floor(Math.random() * 16);
    const nibble = char === "x" ? value : (value & 0x3) | 0x8;
    return nibble.toString(16);
  });
}
const RATE_LIMIT =
  /200400|400312|400340|12400000|操作过快|操作过于频繁|操作太频繁/;
const RETRYABLE =
  /400312|400340|200400|操作过快|操作过于频繁|操作太频繁|请求超时|连接已关闭|timeout|socket|closed|ECONN|1006/i;
const TERMINAL_PRUNABLE = new Set([
  "completed",
  "failed_recovered",
  "recovered",
]);
const MAX_RECONCILE_PASSES = 3;

/** Durable run store backed by dataStore when provided; falls back to memory in tests. */
export class LineupRunStore {
  constructor({ dataStore = null, maxRuns = 30 } = {}) {
    this.dataStore = dataStore;
    this.maxRuns = maxRuns;
    this.runs = new Map();
    this._loading = null;
  }

  async _ensureLoaded() {
    if (!this.dataStore?.listLineupRuns) return;
    if (!this._loading) {
      this._loading = (async () => {
        const stored = await this.dataStore.listLineupRuns();
        for (const [id, run] of Object.entries(stored || {})) {
          if (!this.runs.has(id) && run)
            this.runs.set(String(id), structuredClone(run));
        }
      })();
    }
    await this._loading;
  }

  async _persist(run) {
    if (this.dataStore?.saveLineupRun) {
      await this.dataStore.saveLineupRun(structuredClone(run));
    }
  }

  async _deletePersisted(id) {
    await this.dataStore?.deleteLineupRun?.(id);
  }

  async create(run) {
    await this._ensureLoaded();
    this.runs.set(run.id, structuredClone(run));
    await this._persist(run);
    await this._trim();
    return run.id;
  }

  async update(id, patch) {
    await this._ensureLoaded();
    const old = this.runs.get(id);
    if (!old) throw new Error(`未知运行 ${id}`);
    const next = {
      ...old,
      ...patch,
      id: old.id,
      updatedAt: new Date().toISOString(),
    };
    await this._persist(next);
    this.runs.set(id, structuredClone(next));
    return structuredClone(next);
  }

  async get(id) {
    await this._ensureLoaded();
    let run = this.runs.get(String(id)) || null;
    if (!run && this.dataStore?.getLineupRun) {
      run = await this.dataStore.getLineupRun(String(id));
      if (run) this.runs.set(String(id), structuredClone(run));
    }
    return run ? structuredClone(run) : null;
  }

  async list() {
    await this._ensureLoaded();
    return [...this.runs.values()]
      .map((run) => structuredClone(run))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async _trim() {
    while (this.runs.size > this.maxRuns) {
      const candidate = [...this.runs.values()]
        .filter((run) => TERMINAL_PRUNABLE.has(run.status))
        .sort((a, b) =>
          String(a.createdAt).localeCompare(String(b.createdAt)),
        )[0];
      if (!candidate) break;
      this.runs.delete(candidate.id);
      await this._deletePersisted(candidate.id);
    }
  }
}

function identityOwners(role) {
  return Object.fromEntries(
    Object.keys(role.heroes).map((id) => [String(id), String(id)]),
  );
}

function normalizedArtifact(value) {
  const id = Number(value);
  return Number.isFinite(id) && id > 0 ? id : 0;
}

function commandAction(stage, cmd, params, reason, meta = {}) {
  return { stage, cmd, params, reason, ...meta };
}

function errorWithCommand(error, entry, attempts) {
  const err = error instanceof Error ? error : new Error(String(error));
  if (!err.command) err.command = entry?.cmd;
  if (attempts) err.attempts = attempts;
  return err;
}

function summarizeResponse(cmd, response) {
  if (!response || typeof response !== "object") return undefined;
  if (cmd === "pearl_replaceskill" || cmd === "pearl_exchangeskill") {
    return {
      retSkillId: response.retSkillId,
      pearlMap: response.pearlMap,
    };
  }
  if (cmd === "pet_load") {
    return { power: response.role?.power, pet: response.role?.pet };
  }
  if (
    [
      "hero_exchange",
      "hero_useskin",
      "equipment_changequench",
      "lordweapon_changedefaultweapon",
    ].includes(cmd)
  ) {
    return {
      power: response.role?.power,
      lordWeaponId: response.role?.lordWeaponId,
    };
  }
  if (cmd === "legion_research" || cmd === "legion_resetresearch") {
    return {
      gold: response.role?.gold,
      researchId: response.researchId,
      level: response.level,
      hasRole: Boolean(response.role),
    };
  }
  return undefined;
}

function describeRoleState(entry, role, beforeRole) {
  const { cmd, params } = entry;
  if (!role) return { applied: false, overApplied: false };
  if (cmd === "hero_exchange") {
    const before = beforeRole?.heroes;
    const a = String(params.heroId);
    const b = String(params.targetHeroId);
    const preA = before?.[a]?.coreFingerprint;
    const preB = before?.[b]?.coreFingerprint;
    const nowA = role.heroes[a]?.coreFingerprint;
    const nowB = role.heroes[b]?.coreFingerprint;
    if (!preA || !preB) return { applied: false, overApplied: false };
    return { applied: nowA === preB && nowB === preA, overApplied: false };
  }
  if (cmd === "hero_gointobattle") {
    return {
      applied: role.battleTeam[Number(params.slot)] === String(params.heroId),
      overApplied: false,
    };
  }
  if (cmd === "hero_gobackbattle") {
    const slot = Number(params.slot);
    return {
      applied:
        !role.battleTeam[slot] &&
        !Object.values(role.heroes).some(
          (hero) => hero.battleTeamSlot === slot,
        ),
      overApplied: false,
    };
  }
  if (cmd === "artifact_unload") {
    const hero = role.heroes[String(params.heroId)];
    return {
      applied:
        Boolean(hero) &&
        normalizedArtifact(hero.artifactId) === 0 &&
        normalizedArtifact(hero.pearlId) === 0,
      overApplied: false,
    };
  }
  if (cmd === "artifact_load") {
    const hero = role.heroes[String(params.heroId)];
    return {
      applied:
        Boolean(hero) &&
        normalizedArtifact(hero.artifactId) ===
          normalizedArtifact(params.itemId) &&
        normalizedArtifact(hero.pearlId) === normalizedArtifact(params.pearlId),
      overApplied: false,
    };
  }
  if (cmd === "pearl_unloadskill") {
    return {
      applied:
        (Number(role.pearlMap[String(params.pearlId)]?.skillId) || 0) === 0,
      overApplied: false,
    };
  }
  if (cmd === "pearl_replaceskill") {
    return {
      applied:
        (Number(role.pearlMap[String(params.pearlId)]?.skillId) || 0) ===
        Number(params.skillId),
      overApplied: false,
    };
  }
  if (cmd === "pearl_exchangeskill") {
    const before = beforeRole?.pearlMap || {};
    const p1 = String(params.pearlId1);
    const p2 = String(params.pearlId2);
    const wantedP1 = Number(before[p2]?.skillId) || 0;
    const wantedP2 = Number(before[p1]?.skillId) || 0;
    if (wantedP1 === wantedP2) return { applied: false, overApplied: false };
    const nowP1 = Number(role.pearlMap[p1]?.skillId) || 0;
    const nowP2 = Number(role.pearlMap[p2]?.skillId) || 0;
    return {
      applied: nowP1 === wantedP1 && nowP2 === wantedP2,
      overApplied: false,
    };
  }
  if (cmd === "equipment_changequench") {
    const hero = role.heroes[String(params.heroId)];
    const face =
      Number(hero?.equipment?.[String(params.part)]?.curQuenchId) || 0;
    return { applied: face === Number(entry.expectedFace), overApplied: false };
  }
  if (cmd === "legion_resetresearch") {
    const ids =
      {
        1: [
          101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 112, 113, 114,
        ],
        2: [
          601, 602, 603, 604, 605, 606, 607, 608, 609, 610, 611, 612, 613, 614,
        ],
        3: [
          501, 502, 503, 504, 505, 506, 507, 508, 509, 510, 511, 512, 513, 514,
        ],
        4: [
          201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212, 213, 214,
        ],
        5: [
          401, 402, 403, 404, 405, 406, 407, 408, 409, 410, 411, 412, 413, 414,
        ],
        6: [
          301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313, 314,
        ],
      }[Number(params.type)] || [];
    return {
      applied: ids.every(
        (id) => (Number(role.legionResearch[String(id)]) || 0) === 0,
      ),
      overApplied: false,
    };
  }
  if (cmd === "legion_research") {
    const expected = Number(entry.expectedLevel) || 0;
    const current = Number(role.legionResearch[String(params.researchId)]) || 0;
    if (entry.isMax) {
      return { applied: current >= expected, overApplied: false };
    }
    return {
      applied: current === expected,
      overApplied: current > expected,
    };
  }
  if (cmd === "lordweapon_changedefaultweapon") {
    return {
      applied: role.lordWeaponId === Number(params.weaponId),
      overApplied: false,
    };
  }
  if (cmd === "pet_load") {
    const wantedUid = String(params.slotUId?.uId || "");
    const wantedId = Number(entry.expectedPetId) || 0;
    return {
      applied:
        role.pet.petUId === wantedUid &&
        (!wantedId || role.pet.petId === wantedId),
      overApplied: false,
    };
  }
  if (cmd === "hero_useskin") {
    const hero = role.heroes[String(params.heroId)];
    return {
      applied: Boolean(hero) && Number(hero.useSkin) === Number(params.skinId),
      overApplied: false,
    };
  }
  return { applied: false, overApplied: false };
}

/** Apply the deterministic effect of an acknowledged command to a local copy. */
function advanceRoleAfterSuccess(roleInput, entry) {
  const role = structuredClone(roleInput);
  const { cmd, params } = entry;
  if (cmd === "hero_exchange") {
    const a = String(params.heroId);
    const b = String(params.targetHeroId);
    if (role.heroes[a] && role.heroes[b]) {
      const oldA = role.heroes[a];
      const oldB = role.heroes[b];
      const slotA = oldA.battleTeamSlot;
      const slotB = oldB.battleTeamSlot;
      role.heroes[a] = oldB;
      role.heroes[b] = oldA;
      role.heroes[a].id = a;
      role.heroes[b].id = b;
      role.heroes[a].battleTeamSlot = slotB;
      role.heroes[b].battleTeamSlot = slotA;
      role.battleTeam = {};
      for (const hero of Object.values(role.heroes)) {
        if (
          Number.isInteger(hero.battleTeamSlot) &&
          hero.battleTeamSlot >= 0 &&
          hero.battleTeamSlot <= 4
        ) {
          role.battleTeam[hero.battleTeamSlot] = String(hero.id);
        }
      }
    }
    return role;
  }
  const changeCount = (field, id, delta) => {
    if (!id) return;
    const key = String(id);
    const counts = role[field] || (role[field] = {});
    const next = (Number(counts[key]) || 0) + delta;
    if (next < 0) throw new Error(`${field}.${key} 可用数量不足`);
    if (next > 0) counts[key] = next;
    else delete counts[key];
  };
  if (cmd === "artifact_unload") {
    const hero = role.heroes[String(params.heroId)];
    if (!hero) throw new Error(`鱼灵卸下引用了不存在的英雄 ${params.heroId}`);
    const artifactId =
      Number(hero.artifactId) > 0 ? Number(hero.artifactId) : 0;
    changeCount("artifactInventory", artifactId, 1);
    hero.artifactId = -1;
    hero.pearlId = 0;
    hero.pearlSkillId = 0;
  } else if (cmd === "artifact_load") {
    const hero = role.heroes[String(params.heroId)];
    if (!hero) throw new Error(`鱼灵装配引用了不存在的英雄 ${params.heroId}`);
    const artifactId = Number(params.itemId) || 0;
    if (!artifactId) throw new Error("artifact_load 缺少有效 itemId");
    changeCount("artifactInventory", artifactId, -1);
    hero.artifactId = artifactId;
    hero.pearlId = Number(params.pearlId) || 0;
  } else if (cmd === "pearl_unloadskill") {
    const key = String(params.pearlId);
    const returned = Number(role.pearlMap[key]?.skillId) || 0;
    role.pearlMap[key] = { ...(role.pearlMap[key] || {}), skillId: 0 };
    changeCount("pearlSkillStorage", returned, 1);
  } else if (cmd === "pearl_replaceskill") {
    const key = String(params.pearlId);
    const wanted = Number(params.skillId) || 0;
    const returned = Number(role.pearlMap[key]?.skillId) || 0;
    changeCount("pearlSkillStorage", wanted, -1);
    changeCount("pearlSkillStorage", returned, 1);
    role.pearlMap[key] = {
      ...(role.pearlMap[key] || {}),
      skillId: wanted,
    };
  } else if (cmd === "pearl_exchangeskill") {
    const a = String(params.pearlId1);
    const b = String(params.pearlId2);
    const skillA = Number(role.pearlMap[a]?.skillId) || 0;
    const skillB = Number(role.pearlMap[b]?.skillId) || 0;
    role.pearlMap[a] = { ...(role.pearlMap[a] || {}), skillId: skillB };
    role.pearlMap[b] = { ...(role.pearlMap[b] || {}), skillId: skillA };
  } else {
    return role;
  }
  for (const hero of Object.values(role.heroes)) {
    const pearlId = Number(hero.pearlId) || 0;
    hero.pearlSkillId = pearlId
      ? Number(role.pearlMap[String(pearlId)]?.skillId) || 0
      : 0;
    hero.anchors = extractAnchors(hero);
    hero.coreFingerprint = bundleCoreFingerprint(hero);
    hero.fullFingerprint = bundleFullFingerprint(hero);
  }
  return role;
}

function swapAssignmentMatches(role, sourceRole, assignment) {
  for (const [identity, bundleId] of Object.entries(assignment || {})) {
    const actual = role.heroes?.[String(identity)]?.coreFingerprint;
    const expected = sourceRole.heroes?.[String(bundleId)]?.coreFingerprint;
    if (!actual || !expected || actual !== expected) return false;
  }
  return true;
}

/** Full state-convergent executor with durable audit and exact restoration. */
export class LineupExecutor {
  constructor({
    client,
    runStore = new LineupRunStore(),
    delayMs,
    commandDelayMs,
    researchDelayMs,
    stageReadDelayMs = 600,
    retries = 3,
    requestTimeoutMs = 12_000,
    uncertaintyPolls = 3,
    uncertaintyPollMs = 450,
    researchVerifyBatch = 20,
    rateLimitCooldownMs = 10_000,
    maxRateLimitCooldownMs = 60_000,
    rateLimitRetries = 3,
    sleepFn = sleep,
    logger = console,
  } = {}) {
    if (!client?.sendWithPromise)
      throw new Error("LineupExecutor 需要 GameClient");
    const resolvedCommandDelayMs = Math.max(
      0,
      commandDelayMs ?? delayMs ?? 160,
    );
    const resolvedResearchDelayMs = Math.max(
      0,
      researchDelayMs ?? Math.min(resolvedCommandDelayMs, 90),
    );
    Object.assign(this, {
      client,
      runStore,
      retries,
      requestTimeoutMs,
      uncertaintyPolls,
      uncertaintyPollMs,
      researchVerifyBatch,
      rateLimitCooldownMs: Math.max(0, rateLimitCooldownMs),
      maxRateLimitCooldownMs: Math.max(
        0,
        maxRateLimitCooldownMs,
        rateLimitCooldownMs,
      ),
      rateLimitRetries: Math.max(0, rateLimitRetries),
      commandDelayMs: resolvedCommandDelayMs,
      researchDelayMs: resolvedResearchDelayMs,
      stageReadDelayMs: Math.max(0, stageReadDelayMs),
      logger,
    });
    this._sleep = sleepFn;
    this._rateLimitUntil = 0;
    this._rateLimitStrikes = 0;
  }

  async _waitForCooldown() {
    const wait = this._rateLimitUntil - Date.now();
    if (wait <= 0) return;
    await this._sleep(wait);
    this._rateLimitUntil = 0;
  }

  _noteRateLimit(error, command) {
    if (!RATE_LIMIT.test(error?.message || "")) return 0;
    this._rateLimitStrikes += 1;
    const base = this.rateLimitCooldownMs;
    if (base <= 0) return 0;
    const exponent = Math.min(8, this._rateLimitStrikes - 1);
    const wait = Math.min(this.maxRateLimitCooldownMs, base * 2 ** exponent);
    this._rateLimitUntil = Math.max(this._rateLimitUntil, Date.now() + wait);
    if (wait > 0) {
      this.logger?.warn?.(
        `[lineup] ${command || "请求"} 触发限流，等待 ${Math.ceil(wait / 1000)} 秒后继续`,
      );
    }
    return wait;
  }

  async _role() {
    const maxAttempts = Math.max(1, this.rateLimitRetries + 1);
    let lastError = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      await this._waitForCooldown();
      try {
        return normalizeRoleInfo(
          await this.client.sendWithPromise(
            "role_getroleinfo",
            {},
            this.requestTimeoutMs,
          ),
        );
      } catch (error) {
        lastError = error;
        if (!RATE_LIMIT.test(error.message || "")) throw error;
        this._noteRateLimit(error, "role_getroleinfo");
        if (attempt >= maxAttempts) break;
      }
    }
    throw lastError;
  }

  async _readAfterStageWrites() {
    if (this.stageReadDelayMs > 0) await this._sleep(this.stageReadDelayMs);
    return this._role();
  }

  async _emit(onEvent, event) {
    try {
      await onEvent?.(event);
    } catch {
      // Observability must not interrupt a live account transaction.
    }
  }

  async _appendRunAction(runId, record) {
    const run = await this.runStore.get(runId);
    if (!run) return;
    await this.runStore.update(runId, {
      actions: [...(run.actions || []), record].slice(-4_000),
    });
  }

  async _waitForState(
    entry,
    beforeRole,
    { polls = this.uncertaintyPolls } = {},
  ) {
    let lastRole = null;
    let lastError = null;
    for (let attempt = 0; attempt < polls; attempt += 1) {
      try {
        lastRole = await this._role();
        const state = describeRoleState(entry, lastRole, beforeRole);
        if (state.applied || state.overApplied) {
          return { ...state, role: lastRole, readError: null };
        }
      } catch (error) {
        lastError = error;
      }
      if (attempt + 1 < polls && this.uncertaintyPollMs > 0) {
        await this._sleep(this.uncertaintyPollMs * (attempt + 1));
      }
    }
    return {
      applied: false,
      overApplied: false,
      role: lastRole,
      readError: lastRole ? null : lastError,
    };
  }

  async _performAction(
    entry,
    { runId, preRole, onEvent, verifyAfterSuccess = false },
  ) {
    const history = [];
    let lastError = null;
    let sentAtMs = Date.now();
    let sentAt = new Date(sentAtMs).toISOString();
    const maxAttempts = Math.max(1, this.retries, this.rateLimitRetries + 1);
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      let response = null;
      let failure = null;
      let postRole = null;
      let requestCompleted = false;
      await this._emit(onEvent, {
        type: "action_start",
        cmd: entry.cmd,
        stage: entry.stage,
        attempt,
      });
      try {
        await this._waitForCooldown();
        sentAtMs = Date.now();
        sentAt = new Date(sentAtMs).toISOString();
        response = await this.client.sendWithPromise(
          entry.cmd,
          entry.params,
          this.requestTimeoutMs,
        );
        requestCompleted = true;
        if (verifyAfterSuccess) {
          const observed = await this._waitForState(entry, preRole);
          if (observed.overApplied) {
            throw new Error(`命令 ${entry.cmd} 被重复应用，读回超过目标状态`);
          }
          if (observed.readError) throw observed.readError;
          if (!observed.applied) {
            failure = new Error(`命令 ${entry.cmd} 回执成功但读回未确认生效`);
          } else {
            postRole = observed.role;
          }
        }
      } catch (error) {
        failure = error;
        if (!requestCompleted) this._noteRateLimit(error, entry.cmd);
      }

      if (!failure) {
        history.push({ attempt, ok: true, recovered: false });
        await this._emit(onEvent, {
          type: "action",
          cmd: entry.cmd,
          stage: entry.stage,
          attempt,
          ok: true,
          recovered: false,
          params: entry.params,
        });
        await this._appendRunAction(runId, {
          stage: entry.stage,
          cmd: entry.cmd,
          params: entry.params,
          reason: entry.reason,
          ok: true,
          recovered: false,
          attempts: history,
          responseSummary: summarizeResponse(entry.cmd, response),
          sentAt,
          at: new Date().toISOString(),
          durationMs: Date.now() - sentAtMs,
        });
        const wait =
          entry.cmd === "legion_research"
            ? this.researchDelayMs
            : this.commandDelayMs;
        if (wait > 0) await this._sleep(wait);
        return { response, postRole, recovered: false, attempts: history };
      }

      const rateLimited = RATE_LIMIT.test(failure.message || "");
      lastError = failure;
      history.push({
        attempt,
        ok: false,
        error: failure.message,
        rateLimited,
        sentAt,
        at: new Date().toISOString(),
      });
      await this._emit(onEvent, {
        type: "action",
        cmd: entry.cmd,
        stage: entry.stage,
        attempt,
        ok: false,
        error: failure.message,
        params: entry.params,
      });

      // A timeout/disconnect may mean the write already succeeded. Always read
      // back before deciding to retry, and never blindly resend toggles/swaps.
      const observed = await this._waitForState(entry, preRole, {
        polls: rateLimited ? 1 : Math.max(2, this.uncertaintyPolls),
      });
      if (observed.overApplied) {
        throw errorWithCommand(
          new Error(`命令 ${entry.cmd} 造成超出目标的状态，停止自动补发`),
          entry,
          history,
        );
      }
      if (observed.applied) {
        history[history.length - 1].recovered = true;
        await this._emit(onEvent, {
          type: "action",
          cmd: entry.cmd,
          stage: entry.stage,
          attempt,
          ok: true,
          recovered: true,
          params: entry.params,
        });
        await this._appendRunAction(runId, {
          stage: entry.stage,
          cmd: entry.cmd,
          params: entry.params,
          reason: entry.reason,
          ok: true,
          recovered: true,
          attempts: history,
          sentAt,
          at: new Date().toISOString(),
          durationMs: Date.now() - sentAtMs,
        });
        return {
          response: null,
          postRole: observed.role,
          recovered: true,
          attempts: history,
        };
      }
      if (observed.readError) {
        throw errorWithCommand(
          new Error(
            `命令 ${entry.cmd} 结果不确定且读回失败，禁止盲目重发: ${observed.readError.message}`,
          ),
          entry,
          history,
        );
      }
      const retryBudget = rateLimited
        ? Math.max(1, this.rateLimitRetries + 1)
        : Math.max(1, this.retries);
      if (attempt >= retryBudget || !RETRYABLE.test(failure.message || "")) {
        break;
      }
      if (!rateLimited) {
        const backoff = Math.min(5000, 500 * 2 ** (attempt - 1));
        if (backoff > 0) await this._sleep(backoff);
      }
    }
    const error = errorWithCommand(
      lastError || new Error(`命令 ${entry.cmd} 执行失败`),
      entry,
      history,
    );
    await this._appendRunAction(runId, {
      stage: entry.stage,
      cmd: entry.cmd,
      params: entry.params,
      reason: entry.reason,
      ok: false,
      error: error.message,
      attempts: history,
      sentAt,
      at: new Date().toISOString(),
    });
    throw error;
  }

  async preview({
    target,
    protectedHeroIds = [],
    weights = {},
    targetSelector,
  } = {}) {
    const wanted = normalizeTargetPreset(target, targetSelector);
    const role = await this._role();
    return createPreview(role, wanted, { protectedHeroIds, weights });
  }

  async execute({
    tokenId,
    target,
    protectedHeroIds = [],
    weights = {},
    targetSelector,
    confirm = false,
    planHash,
    onEvent,
  } = {}) {
    if (!confirm) throw new Error("必须确认完整预览后才能执行写入");
    if (!planHash) throw new Error("缺少预览 planHash，请重新生成只读方案");
    const wanted = normalizeTargetPreset(target, targetSelector);
    const beforeRole = await this._role();
    const initialPreview = createPreview(beforeRole, wanted, {
      protectedHeroIds,
      weights,
    });
    if (planHash !== initialPreview.planHash) {
      const error = new Error(
        "账号状态或目标预设已变化，旧预览已失效，请重新分析",
      );
      error.code = "LINEUP_PLAN_STALE";
      throw error;
    }
    const startedAt = new Date().toISOString();
    const id = createRunId();
    const owners = identityOwners(beforeRole);
    const run = {
      id,
      tokenId: String(tokenId || ""),
      roleId: beforeRole.roleId,
      mode: "execute",
      schemaVersion: 1,
      status: "running",
      phase: "planned",
      createdAt: startedAt,
      updatedAt: startedAt,
      targetName: wanted.name,
      targetHash: hashText(stableStringify({ wanted, planHash })),
      planHash,
      beforeSnapshot: structuredClone(beforeRole),
      beforeLog: redactRoleForLog(beforeRole),
      initialPreview,
      plannedSwaps: initialPreview.swaps,
      currentOwners: { ...owners },
      actions: [],
      error: null,
      finalVerification: null,
      failedVerification: null,
      rollback: null,
    };
    await this.runStore.create(run);
    try {
      const reconciled = await this._reconcile(wanted, {
        runId: id,
        owners,
        protectedHeroIds,
        weights,
        allowSwaps: true,
        recovery: false,
        onEvent,
        initialRole: beforeRole,
      });
      const finalRole = reconciled.role;
      const verification = finalVerification(finalRole, wanted);
      await this.runStore.update(id, {
        status: verification.ok ? "completed" : "verification_failed",
        phase: "completed",
        currentOwners: { ...reconciled.owners },
        finalLog: redactRoleForLog(finalRole),
        finalVerification: verification,
      });
      if (!verification.ok) {
        const error = new Error(
          `最终验收有 ${verification.mismatches.length} 项不一致`,
        );
        error.code = "LINEUP_VERIFICATION_FAILED";
        error.verification = verification;
        throw error;
      }
      const completed = await this.runStore.get(id);
      return {
        id,
        status: completed.status,
        verification,
        preview: initialPreview,
        runs: completed,
      };
    } catch (error) {
      const failedVerification = error.verification || null;
      await this.runStore.update(id, {
        phase: "recovering",
        error: error.message,
        failedVerification,
      });
      let rollbackResult;
      try {
        rollbackResult = await this._rollbackRun(id, { onEvent });
      } catch (rollbackError) {
        rollbackResult = { ok: false, error: rollbackError.message };
      }
      const rollback = { ...rollbackResult };
      delete rollback.finalRole;
      const status = rollback.ok
        ? "failed_recovered"
        : "manual_intervention_required";
      const finalRole = rollbackResult.finalRole || (await this._safeRole());
      const failedRun = await this.runStore.update(id, {
        status,
        phase: "finished",
        rollback,
        finalLog: redactRoleForLog(finalRole),
        finalVerification: rollback.verification || null,
        failedVerification,
      });
      const wrapped = new Error(
        rollback.ok
          ? `${error.message}；已恢复到运行前状态`
          : `${error.message}；自动恢复失败：${rollback.error || "见运行记录"}`,
      );
      wrapped.operationId = id;
      wrapped.rollback = rollback;
      wrapped.cause = error;
      wrapped.status = status;
      wrapped.finalVerification = failedRun.finalVerification;
      throw wrapped;
    }
  }

  /** Rebuild exact current identity -> original bundle mapping from fingerprints. */
  _inferOwners(beforeRole, currentRole, storedOwners = {}) {
    const result = {};
    const used = new Set();
    const currentIds = Object.keys(currentRole.heroes);
    const beforeIds = Object.keys(beforeRole.heroes);
    if (currentIds.length !== beforeIds.length) {
      throw new Error("恢复时英雄数量与原快照不一致，无法确认培养包归属");
    }
    // First preference: previously persisted mapping if its core still matches.
    for (const identity of currentIds) {
      const preferred = String(storedOwners?.[identity] || "");
      const original = beforeRole.heroes[preferred];
      const current = currentRole.heroes[identity];
      if (
        original &&
        !used.has(preferred) &&
        current.coreFingerprint === original.coreFingerprint
      ) {
        result[identity] = preferred;
        used.add(preferred);
      }
    }
    // Then match untouched full fingerprints (artifact/pearl/skin included).
    for (const identity of currentIds) {
      if (result[identity]) continue;
      const current = currentRole.heroes[identity];
      const candidates = beforeIds.filter((bundleId) => {
        if (used.has(bundleId)) return false;
        return (
          beforeRole.heroes[bundleId].fullFingerprint ===
          current.fullFingerprint
        );
      });
      if (candidates.length === 1) {
        result[identity] = candidates[0];
        used.add(candidates[0]);
      }
    }
    // Finally match the cleanup-invariant core fingerprint.
    for (const identity of currentIds) {
      if (result[identity]) continue;
      const current = currentRole.heroes[identity];
      const candidates = beforeIds.filter((bundleId) => {
        if (used.has(bundleId)) return false;
        return (
          beforeRole.heroes[bundleId].coreFingerprint ===
          current.coreFingerprint
        );
      });
      if (!candidates.length) {
        throw new Error(`无法识别英雄 ${identity} 当前持有的原始培养包`);
      }
      const preferred = String(storedOwners?.[identity] || "");
      const chosen = candidates.includes(preferred) ? preferred : candidates[0];
      result[identity] = chosen;
      used.add(chosen);
    }
    return result;
  }

  async recover(runId, { onEvent } = {}) {
    const run = await this.runStore.get(runId);
    if (!run) throw new Error("运行记录不存在");
    if (!run.beforeSnapshot?.heroes) {
      throw new Error("运行记录缺少持久化运行前快照");
    }
    await this.runStore.update(runId, {
      status: "recovering",
      phase: "manual_recovery",
      error: null,
    });
    try {
      const rollbackResult = await this._rollbackRun(runId, { onEvent });
      const rollback = { ...rollbackResult };
      delete rollback.finalRole;
      const finalRole = rollbackResult.finalRole || (await this._safeRole());
      await this.runStore.update(runId, {
        status: rollback.ok ? "recovered" : "manual_intervention_required",
        phase: "finished",
        rollback,
        finalLog: redactRoleForLog(finalRole),
        finalVerification: rollback.verification || null,
      });
      return this.runStore.get(runId);
    } catch (error) {
      const finalRole = await this._safeRole();
      await this.runStore.update(runId, {
        status: "manual_intervention_required",
        phase: "finished",
        rollback: { ok: false, error: error.message },
        finalLog: redactRoleForLog(finalRole),
      });
      throw error;
    }
  }

  async _rollbackRun(runId, { onEvent } = {}) {
    const run = await this.runStore.get(runId);
    const beforeRole = normalizeRoleInfo(run.beforeSnapshot);
    const beforeTarget = buildRestoreTarget(beforeRole, "运行前配置");
    let current = await this._role();
    const owners = this._inferOwners(
      beforeRole,
      current,
      run.currentOwners || {},
    );
    const desired = identityOwners(beforeRole);
    const plan = buildSwapPlan({
      currentOwners: owners,
      desiredAssignment: desired,
    });
    let rolling = structuredClone(current);
    for (const swap of plan.swaps) {
      const entry = commandAction(
        "recoverySwap",
        "hero_exchange",
        {
          heroId: String(swap.heroId),
          targetHeroId: Number(swap.targetHeroId),
        },
        `恢复培养包 ${swap.movesBundle} 到英雄 ${swap.heroId}`,
        swap,
      );
      const result = await this._performAction(entry, {
        runId,
        preRole: rolling,
        onEvent,
        verifyAfterSuccess: false,
      });
      rolling = result.postRole || advanceRoleAfterSuccess(rolling, entry);
      const a = String(swap.heroId);
      const b = String(swap.targetHeroId);
      [owners[a], owners[b]] = [owners[b], owners[a]];
      await this.runStore.update(runId, { currentOwners: { ...owners } });
    }
    if (plan.swaps.length) {
      current = await this._readAfterStageWrites();
      if (!swapAssignmentMatches(current, beforeRole, desired)) {
        throw new Error("恢复互换读回校验失败，停止后续恢复");
      }
      await this.runStore.update(runId, { currentOwners: { ...owners } });
    } else {
      current = rolling;
    }
    const finalRole = await this._reconcileCleanup(beforeTarget, {
      runId,
      protectedHeroIds: [],
      onEvent,
      recovery: true,
      initialRole: current,
    });
    const verification = finalVerification(finalRole, beforeTarget);
    return {
      ok: verification.ok,
      verification,
      recovered: verification.ok,
      owners,
      error: verification.ok
        ? null
        : `恢复后仍有 ${verification.mismatches.length} 项不一致`,
      finalRole,
    };
  }

  async _reconcile(
    target,
    {
      runId,
      owners,
      protectedHeroIds,
      weights,
      allowSwaps,
      recovery,
      onEvent,
      initialRole,
    },
  ) {
    let current = initialRole
      ? structuredClone(initialRole)
      : await this._role();
    if (allowSwaps) {
      const sourceRole = structuredClone(current);
      const preview = createPreview(sourceRole, target, {
        protectedHeroIds,
        weights,
      });
      await this.runStore.update(runId, {
        phase: recovery ? "recovering" : "swapping",
        plannedSwaps: preview.swaps,
      });
      let rolling = structuredClone(sourceRole);
      for (const swap of preview.swaps) {
        const entry = commandAction(
          "swap",
          "hero_exchange",
          {
            heroId: String(swap.heroId),
            targetHeroId: Number(swap.targetHeroId),
          },
          `将培养包 ${swap.movesBundle} 分配给英雄 ${swap.heroId}，置换出 ${swap.displacedBundle}`,
          swap,
        );
        const result = await this._performAction(entry, {
          runId,
          preRole: rolling,
          onEvent,
          verifyAfterSuccess: false,
        });
        rolling = result.postRole || advanceRoleAfterSuccess(rolling, entry);
        const a = String(swap.heroId);
        const b = String(swap.targetHeroId);
        [owners[a], owners[b]] = [owners[b], owners[a]];
        await this.runStore.update(runId, { currentOwners: { ...owners } });
      }
      if (preview.swaps.length) {
        current = await this._readAfterStageWrites();
        if (!swapAssignmentMatches(current, sourceRole, preview.assignment)) {
          throw new Error("互换阶段读回校验失败，停止后续清理");
        }
      } else {
        current = rolling;
      }
    }
    const finalRole = await this._reconcileCleanup(target, {
      runId,
      protectedHeroIds,
      onEvent,
      recovery,
      initialRole: current,
    });
    return { owners, role: finalRole };
  }

  async _reconcileCleanup(
    target,
    { runId, protectedHeroIds, onEvent, recovery, initialRole },
  ) {
    let current = initialRole
      ? structuredClone(initialRole)
      : await this._role();
    for (const stage of CLEANUP_STAGES) {
      if (stage === "position") {
        current = await this._reconcilePositions(target, {
          runId,
          protectedHeroIds,
          onEvent,
          recovery,
          initialRole: current,
        });
      } else if (stage === "research") {
        current = await this._reconcileResearch(target, {
          runId,
          onEvent,
          recovery,
          initialRole: current,
        });
      } else {
        current = await this._reconcileSimpleStage(stage, target, {
          runId,
          protectedHeroIds,
          onEvent,
          recovery,
          initialRole: current,
        });
      }
    }
    return current;
  }

  async _setPhase(runId, phase) {
    await this.runStore.update(runId, { phase });
  }

  async _reconcilePositions(
    target,
    { runId, protectedHeroIds, onEvent, recovery, initialRole },
  ) {
    await this._setPhase(runId, recovery ? "recovering:position" : "position");
    let current = initialRole
      ? structuredClone(initialRole)
      : await this._role();
    for (let pass = 0; pass < MAX_RECONCILE_PASSES; pass += 1) {
      const actions = createPositionPlan(current, target, {
        protectedHeroIds,
        firstOnly: false,
      });
      if (!actions.length) return current;
      let rolling = structuredClone(current);
      for (const entry of actions) {
        const result = await this._performAction(entry, {
          runId,
          preRole: rolling,
          onEvent,
          verifyAfterSuccess: false,
        });
        rolling = result.postRole || rolling;
      }
      current = await this._readAfterStageWrites();
    }
    const remaining = createPositionPlan(current, target, {
      protectedHeroIds,
      firstOnly: false,
    });
    if (remaining.length) {
      throw new Error(
        `站位经过 ${MAX_RECONCILE_PASSES} 轮仍有 ${remaining.length} 项未对齐`,
      );
    }
    return current;
  }

  async _reconcileSimpleStage(
    stage,
    target,
    { runId, protectedHeroIds, onEvent, recovery, initialRole },
  ) {
    await this._setPhase(runId, recovery ? `recovering:${stage}` : stage);
    let current = initialRole
      ? structuredClone(initialRole)
      : await this._role();
    for (let pass = 0; pass < MAX_RECONCILE_PASSES; pass += 1) {
      const actions = createCleanupPlan(current, target, {
        protectedHeroIds,
        stages: [stage],
      }).actions;
      if (!actions.length) return current;
      let rolling = structuredClone(current);
      for (const entry of actions) {
        const result = await this._performAction(entry, {
          runId,
          preRole: rolling,
          onEvent,
          verifyAfterSuccess: false,
        });
        rolling = result.postRole || advanceRoleAfterSuccess(rolling, entry);
      }
      current = await this._readAfterStageWrites();
    }
    const remaining = createCleanupPlan(current, target, {
      protectedHeroIds,
      stages: [stage],
    }).actions;
    if (remaining.length) {
      throw new Error(
        `阶段 ${stage} 经过 ${MAX_RECONCILE_PASSES} 轮仍有 ${remaining.length} 项未对齐`,
      );
    }
    return current;
  }

  async _reconcileResearch(target, { runId, onEvent, recovery, initialRole }) {
    await this._setPhase(runId, recovery ? "recovering:research" : "research");
    // Reset first, independently read back, then plan learning from real state.
    let current = initialRole
      ? structuredClone(initialRole)
      : await this._role();
    for (let resetPass = 0; resetPass < 2; resetPass += 1) {
      const resets = createResearchPlan(current, target).filter(
        (entry) => entry.cmd === "legion_resetresearch",
      );
      if (!resets.length) break;
      let rolling = structuredClone(current);
      for (const entry of resets) {
        const result = await this._performAction(entry, {
          runId,
          preRole: rolling,
          onEvent,
          verifyAfterSuccess: false,
        });
        rolling = result.postRole || rolling;
      }
      current = await this._readAfterStageWrites();
    }
    if (
      createResearchPlan(current, target).some(
        (entry) => entry.cmd === "legion_resetresearch",
      )
    ) {
      throw new Error("军团科技重置后仍存在需要重置的类型");
    }
    for (let pass = 0; pass < MAX_RECONCILE_PASSES; pass += 1) {
      const learn = createResearchPlan(current, target).filter(
        (entry) => entry.cmd === "legion_research",
      );
      if (!learn.length) return current;
      const pendingExpected = {};
      for (let index = 0; index < learn.length; index += 1) {
        const entry = learn[index];
        const result = await this._performAction(entry, {
          runId,
          preRole: current,
          onEvent,
          verifyAfterSuccess: false,
        });
        if (result.postRole) current = result.postRole;
        pendingExpected[String(entry.params.researchId)] = entry.expectedLevel;
        const shouldVerify =
          (index + 1) % Math.max(1, this.researchVerifyBatch) === 0 ||
          index === learn.length - 1;
        if (shouldVerify) {
          current = await this._waitForExpectedResearchLevels(pendingExpected, {
            delayBeforeRead: true,
          });
          for (const id of Object.keys(pendingExpected)) {
            delete pendingExpected[id];
          }
        }
      }
    }
    if (createResearchPlan(current, target).length) {
      throw new Error("军团科技经过多轮学习仍未对齐");
    }
    return current;
  }

  async _waitForExpectedResearchLevels(
    expectedLevels,
    { delayBeforeRead = false } = {},
  ) {
    let lastRole = null;
    let lastError = null;
    const polls = Math.max(2, this.uncertaintyPolls);
    if (delayBeforeRead && this.stageReadDelayMs > 0) {
      await this._sleep(this.stageReadDelayMs);
    }
    for (let attempt = 0; attempt < polls; attempt += 1) {
      try {
        lastRole = await this._role();
        let allMatched = true;
        for (const [id, expected] of Object.entries(expectedLevels)) {
          const actual = Number(lastRole.legionResearch[id]) || 0;
          if (actual > expected) {
            throw new Error(
              `科技 ${id} 读回等级 ${actual} 超过预期 ${expected}`,
            );
          }
          if (actual < expected) allMatched = false;
        }
        if (allMatched) return lastRole;
      } catch (error) {
        if (/超过预期/.test(error.message)) throw error;
        lastError = error;
      }
      if (attempt + 1 < polls && this.uncertaintyPollMs > 0) {
        await this._sleep(this.uncertaintyPollMs * (attempt + 1));
      }
    }
    if (!lastRole) {
      throw lastError || new Error("军团科技学习后无法读回角色");
    }
    const mismatch = Object.entries(expectedLevels)
      .map(([id, expected]) => [
        id,
        Number(lastRole.legionResearch[id]) || 0,
        expected,
      ])
      .filter(([, actual, expected]) => actual !== expected);
    throw new Error(`军团科技批量读回不一致: ${JSON.stringify(mismatch)}`);
  }

  async _safeRole() {
    try {
      return await this._role();
    } catch {
      return {
        roleId: 0,
        power: 0,
        lordWeaponId: 0,
        toyLevel: 0,
        pet: {},
        battleTeam: {},
        heroes: {},
        legionResearch: {},
      };
    }
  }
}

function hashText(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
