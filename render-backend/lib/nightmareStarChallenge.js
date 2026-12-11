import { getNightmareWeekKey } from "./nightmareWeeklyBatch.js";

export const NIGHTMARE_STAR_LAYERS = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);

export const NIGHTMARE_STAR_COMMANDS = Object.freeze({
  getInfo: "nmext_getinfo",
  startBoss: "nmext_startboss",
  claimReward: "nmext_claimstarreward",
  draw: "nmext_drawturntable",
  getRoleInfo: "nightmare_getroleinfo",
  getPresetTeams: "presetteam_typegetinfo",
  getCurrentRole: "role_getroleinfo",
});

export const NIGHTMARE_STAR_WHEELS = Object.freeze({
  copper: Object.freeze({
    label: "铜",
    itemId: 36997,
  }),
  silver: Object.freeze({
    label: "银",
    itemId: 36998,
  }),
  gold: Object.freeze({
    label: "金",
    itemId: 36999,
  }),
});

const STAR_ITEM_NAMES = Object.freeze({
  36997: "铜质星章",
  36998: "银质星章",
  36999: "金质星章",
});
const STAR_RATE_LIMIT_CODE = 400312;
const STAR_RATE_LIMIT_RETRIES = 8;
const STAR_RATE_LIMIT_DELAY_MS = 2500;

export const NIGHTMARE_STAR_MILESTONES = Object.freeze([
  Object.freeze({ id: 1, totalStars: 2, currency: "copper", amount: 1 }),
  Object.freeze({ id: 2, totalStars: 4, currency: "copper", amount: 1 }),
  Object.freeze({ id: 3, totalStars: 6, currency: "copper", amount: 1 }),
  Object.freeze({ id: 4, totalStars: 8, currency: "silver", amount: 1 }),
  Object.freeze({ id: 5, totalStars: 10, currency: "copper", amount: 2 }),
  Object.freeze({ id: 6, totalStars: 12, currency: "silver", amount: 1 }),
  Object.freeze({ id: 7, totalStars: 15, currency: "gold", amount: 1 }),
  Object.freeze({ id: 8, totalStars: 18, currency: "silver", amount: 2 }),
  Object.freeze({ id: 9, totalStars: 21, currency: "gold", amount: 1 }),
  Object.freeze({ id: 10, totalStars: 24, currency: "gold", amount: 1 }),
]);

export const DEFAULT_NIGHTMARE_STAR_SETTINGS = Object.freeze({
  challengeEnabled: true,
  autoClaim: true,
  autoDraw: true,
  drawCopper: true,
  drawSilver: true,
  drawGold: true,
  maxDrawsPerCurrency: 100,
  unknownResultRetry: 1,
});

function booleanValue(value, fallback) {
  if (value === undefined || value === null) return fallback;
  return value === true || value === 1 || value === "1" || value === "true";
}

function integerInRange(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(parsed)));
}

function isTruthyFlag(value) {
  return value === true || value === 1 || value === "1" || value === "true";
}

function isMapLike(value) {
  return Boolean(
    value &&
    typeof value === "object" &&
    (value instanceof Map ||
      value.constructor?.name === "Map" ||
      typeof value.get === "function"),
  );
}

function collectionEntries(value) {
  if (value === undefined || value === null) return [];
  if (isMapLike(value)) {
    if (typeof value.entries === "function") return [...value.entries()];
    const entries = [];
    value.forEach?.((entryValue, entryKey) => {
      entries.push([entryKey, entryValue]);
    });
    return entries;
  }
  if (Array.isArray(value)) {
    if (
      value.every(
        (entry) =>
          Array.isArray(entry) && entry.length >= 2 && !Array.isArray(entry[0]),
      )
    ) {
      return value.map(([entryKey, entryValue]) => [entryKey, entryValue]);
    }
    return value.map((entryValue, entryKey) => [entryKey, entryValue]);
  }
  if (typeof value === "object") {
    return Object.entries(value).filter(([entryKey]) => entryKey !== "_idx");
  }
  return [];
}

function collectionValue(value, key) {
  const expected = String(key);
  for (const [entryKey, entryValue] of collectionEntries(value)) {
    if (String(entryKey) === expected) return entryValue;
  }
  return undefined;
}

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function optionalNumber(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function starCount(value) {
  return collectionEntries(value).reduce(
    (total, [, completed]) => total + (isTruthyFlag(completed) ? 1 : 0),
    0,
  );
}

function rewardText(rewards = []) {
  return (Array.isArray(rewards) ? rewards : [])
    .map(
      (entry) =>
        `${
          entry?.name ||
          STAR_ITEM_NAMES[entry?.itemId] ||
          `物品${entry?.itemId ?? "未知"}`
        }×${numberValue(entry?.value, 1)}`,
    )
    .join("、");
}

function sleepWith(delayMs) {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export function normalizeNightmareStarSettings(input = {}) {
  return {
    challengeEnabled: booleanValue(
      input?.challengeEnabled,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.challengeEnabled,
    ),
    autoClaim: booleanValue(
      input?.autoClaim,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.autoClaim,
    ),
    autoDraw: booleanValue(
      input?.autoDraw,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.autoDraw,
    ),
    drawCopper: booleanValue(
      input?.drawCopper,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.drawCopper,
    ),
    drawSilver: booleanValue(
      input?.drawSilver,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.drawSilver,
    ),
    drawGold: booleanValue(
      input?.drawGold,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.drawGold,
    ),
    maxDrawsPerCurrency: integerInRange(
      input?.maxDrawsPerCurrency,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.maxDrawsPerCurrency,
      1,
      100,
    ),
    unknownResultRetry: integerInRange(
      input?.unknownResultRetry,
      DEFAULT_NIGHTMARE_STAR_SETTINGS.unknownResultRetry,
      0,
      1,
    ),
  };
}

export function extractNightmareStarState(response = {}) {
  const root = response?.roleNMExt || response || {};
  const starFightCntMap = root.starFightCntMap;
  const privilegeStarFightCntMap = root.privilegeStarFightCntMap;
  const starBossCompleteMap = root.starBossCompleteMap;
  const rewardsClaimed = new Set(
    collectionEntries(root.starRewardsClaimedMap)
      .filter(([, claimed]) => isTruthyFlag(claimed))
      .map(([id]) => numberValue(id)),
  );
  const layers = Object.fromEntries(
    NIGHTMARE_STAR_LAYERS.map((bossId) => [
      bossId,
      {
        bossId,
        baseCount: numberValue(collectionValue(starFightCntMap, bossId)),
        privilegeCount: numberValue(
          collectionValue(privilegeStarFightCntMap, bossId),
        ),
        stars: starCount(collectionValue(starBossCompleteMap, bossId)),
      },
    ]),
  );
  for (const layer of Object.values(layers)) {
    layer.attemptedCount = layer.baseCount + layer.privilegeCount;
  }
  const items = Object.fromEntries(
    Object.values(NIGHTMARE_STAR_WHEELS).map((wheel) => [
      wheel.itemId,
      numberValue(collectionValue(root.hasKeyCntMap, wheel.itemId)),
    ]),
  );
  const resetSeconds = optionalNumber(root.starResetTime);
  return {
    resetAt:
      resetSeconds && resetSeconds > 0
        ? new Date(resetSeconds * 1000).toISOString()
        : null,
    totalStars: Object.values(layers).reduce(
      (total, layer) => total + layer.stars,
      0,
    ),
    layers,
    claimedMilestoneIds: [...rewardsClaimed].filter(
      (id) => Number.isInteger(id) && id > 0,
    ),
    items,
  };
}

export function extractNightmareStarEligibility(
  response = {},
  { now = new Date() } = {},
) {
  const weekKey = getNightmareWeekKey(now);
  const weekAward =
    response?.weekAward || response?.nightMareData?.weekAward || {};
  const compactWeekKey = weekKey.replaceAll("-", "");
  const directWeek =
    weekAward &&
    typeof weekAward === "object" &&
    (Object.hasOwn(weekAward, "maxLevel") ||
      Object.hasOwn(weekAward, "levelReward"))
      ? weekAward
      : null;
  const week =
    collectionValue(weekAward, compactWeekKey) ||
    collectionValue(weekAward, weekKey) ||
    directWeek ||
    null;
  const maxLevel = numberValue(week?.maxLevel);
  return {
    eligible: maxLevel >= 8,
    maxLevel,
    weekKey,
  };
}

export function starMilestonesForTotal(totalStars) {
  const total = Math.max(0, Math.min(24, numberValue(totalStars)));
  return NIGHTMARE_STAR_MILESTONES.filter(
    (milestone) => total >= milestone.totalStars,
  );
}

export function pendingStarMilestones(state) {
  const claimed = new Set(
    (state?.claimedMilestoneIds || []).map((id) => Number(id)),
  );
  return starMilestonesForTotal(state?.totalStars).filter(
    (milestone) => !claimed.has(milestone.id),
  );
}

export function nightmareStarPresetTeamType(bossId) {
  const layer = numberValue(bossId);
  if (!NIGHTMARE_STAR_LAYERS.includes(layer)) return 0;
  return 100 + layer;
}

export function extractNightmareStarPresetTeams(response = {}) {
  const teamMap =
    response?.presetTeamMap ||
    response?.presetTeamInfo?.presetTeamMap ||
    response?.presetTeamInfo?.presetTeamInfo ||
    response?.presetTeamInfo ||
    response;
  const presets = {};
  for (const [teamTypeValue, preset] of collectionEntries(teamMap)) {
    const teamType = numberValue(teamTypeValue);
    if (teamType < 101 || teamType > 108 || !preset) continue;
    const battleTeam = {};
    for (const [slotValue, hero] of collectionEntries(preset.teamInfo)) {
      const slot = numberValue(slotValue);
      const heroId = numberValue(hero?.heroId ?? hero);
      if (Number.isInteger(slot) && heroId > 0) {
        battleTeam[String(slot)] = heroId;
      }
    }
    if (Object.keys(battleTeam).length === 0) continue;
    presets[teamType] = {
      teamType,
      battleTeam,
      lordWeaponId:
        preset?.weapon?.weaponId === undefined ||
        preset?.weapon?.weaponId === null
          ? null
          : numberValue(preset.weapon.weaponId),
      petUId:
        preset?.petUId === undefined || preset?.petUId === null
          ? null
          : String(preset.petUId),
    };
  }
  return presets;
}

export function extractNightmareStarCurrentTeam(response = {}) {
  const role = response?.role || response?.roleInfo || response || {};
  const battleTeam = {};
  for (const [slotValue, hero] of collectionEntries(role.battleTeam)) {
    const slot = numberValue(hero?.slot ?? slotValue);
    const heroId = numberValue(hero?.heroId ?? hero);
    if (Number.isInteger(slot) && heroId > 0) {
      battleTeam[String(slot)] = heroId;
    }
  }
  return {
    teamType: 0,
    battleTeam,
    lordWeaponId: numberValue(role.lordWeaponId),
    petUId: String(role.petData?.petUId || role.petUId || ""),
  };
}

function protocolError(error) {
  return error && Number.isFinite(Number(error.code)) && Number(error.code) > 0;
}

function isRateLimitError(error) {
  return (
    Number(error?.code) === STAR_RATE_LIMIT_CODE ||
    /400312|操作过快|操作太快/.test(String(error?.message || error || ""))
  );
}

async function sendStarCommand(
  send,
  cmd,
  params,
  timeout,
  { label, log, sleep },
) {
  for (let retry = 0; ; retry += 1) {
    try {
      return await send(cmd, params, timeout);
    } catch (error) {
      if (!isRateLimitError(error) || retry >= STAR_RATE_LIMIT_RETRIES) {
        throw error;
      }
      log(
        `${label}触发服务器限流（400312），${STAR_RATE_LIMIT_DELAY_MS / 1000} 秒后重试本步骤（${retry + 1}/${STAR_RATE_LIMIT_RETRIES}）`,
        "warning",
      );
      await sleep(STAR_RATE_LIMIT_DELAY_MS);
    }
  }
}

async function readStarState(send) {
  const response = await send(NIGHTMARE_STAR_COMMANDS.getInfo, {}, 12_000);
  return { response, state: extractNightmareStarState(response) };
}

function layerChanged(before, after, bossId) {
  const previous = before?.layers?.[bossId] || {
    attemptedCount: 0,
    stars: 0,
  };
  const current = after?.layers?.[bossId] || {};
  return (
    numberValue(current.attemptedCount) >
      numberValue(previous.attemptedCount) ||
    numberValue(current.stars) > numberValue(previous.stars)
  );
}

async function confirmLayerResult(
  send,
  bossId,
  before,
  { sleep, attempts = 3, delayMs = 350 } = {},
) {
  let latest = null;
  for (let index = 0; index < attempts; index += 1) {
    try {
      latest = await readStarState(send);
      if (layerChanged(before, latest.state, bossId)) {
        return { confirmed: true, ...latest };
      }
    } catch (error) {
      if (index === attempts - 1) {
        return { confirmed: false, error, state: latest?.state || before };
      }
    }
    if (index < attempts - 1) await sleep(delayMs);
  }
  return {
    confirmed: false,
    state: latest?.state || before,
    querySucceeded: Boolean(latest),
  };
}

async function challengeLayer(
  send,
  { bossId, state, team, settings, log, sleep },
) {
  const presetTeamType = nightmareStarPresetTeamType(bossId);
  const maxSends = 1 + settings.unknownResultRetry;
  let currentState = state;
  let sends = 0;

  while (sends < maxSends) {
    sends += 1;
    const before = currentState.layers[bossId];
    const teamText = Object.entries(team.battleTeam)
      .sort(([left], [right]) => Number(left) - Number(right))
      .map(([slot, heroId]) => `${slot}:${heroId}`)
      .join("/");
    log(
      `第 ${bossId} 层开始挑战（第 ${sends} 次发送，阵容${
        presetTeamType === team.teamType
          ? `预设 ${presetTeamType}`
          : "当前主力回退"
      }；英雄 ${teamText}；武器 ${numberValue(team.lordWeaponId)}）`,
      "info",
    );
    try {
      const response = await sendStarCommand(
        send,
        NIGHTMARE_STAR_COMMANDS.startBoss,
        {
          bossId,
          battleTeam: new Map(
            Object.entries(team.battleTeam).map(([slot, heroId]) => [
              Number(slot),
              Number(heroId),
            ]),
          ),
          lordWeaponId: numberValue(team.lordWeaponId),
          presetTeamType: numberValue(team.teamType),
          petUId: String(team.petUId || ""),
        },
        35_000,
        {
          label: `第 ${bossId} 层挑战`,
          log,
          sleep,
        },
      );
      const confirmed = await confirmLayerResult(send, bossId, currentState, {
        sleep,
      });
      if (confirmed.confirmed) {
        currentState = confirmed.state;
        const layer = currentState.layers[bossId];
        log(
          `第 ${bossId} 层完成：${layer.stars} 星，本次累计挑战 ${layer.attemptedCount} 次${
            response?.isWin === false ? "，战斗未胜利" : ""
          }`,
          "success",
        );
        return {
          state: currentState,
          result: {
            bossId,
            sends,
            status: "completed",
            stars: layer.stars,
            attemptedCount: layer.attemptedCount,
          },
        };
      }
      if (sends >= maxSends) {
        log(
          `第 ${bossId} 层请求返回成功，但复查后次数和星级均未变化，已停止补发`,
          "warning",
        );
        return {
          state: currentState,
          result: {
            bossId,
            sends,
            status: "unknown",
            reason: "挑战响应与服务器状态不一致",
            stars: before.stars,
            attemptedCount: before.attemptedCount,
          },
        };
      }
      log(
        `第 ${bossId} 层请求返回成功但次数未变化，按配置补触发一次`,
        "warning",
      );
    } catch (error) {
      if (protocolError(error)) {
        log(`第 ${bossId} 层服务器拒绝：${error.message}`, "error");
        return {
          state: currentState,
          result: {
            bossId,
            sends,
            status: "error",
            reason: error.message,
            stars: before.stars,
            attemptedCount: before.attemptedCount,
          },
        };
      }
      const confirmed = await confirmLayerResult(send, bossId, currentState, {
        sleep,
      });
      if (confirmed.confirmed) {
        currentState = confirmed.state;
        const layer = currentState.layers[bossId];
        log(
          `第 ${bossId} 层请求结果曾不确定，复查确认已执行：${layer.stars} 星`,
          "warning",
        );
        return {
          state: currentState,
          result: {
            bossId,
            sends,
            status: "completed-after-recovery",
            stars: layer.stars,
            attemptedCount: layer.attemptedCount,
          },
        };
      }
      if (!confirmed.querySucceeded) {
        log(
          `第 ${bossId} 层结果未知且无法复查，已停止该关卡以避免重复消耗：${error.message}`,
          "error",
        );
        return {
          state: currentState,
          result: {
            bossId,
            sends,
            status: "unknown",
            reason: `${error.message}；复查失败`,
            stars: before.stars,
            attemptedCount: before.attemptedCount,
          },
        };
      }
      if (sends >= maxSends) {
        log(
          `第 ${bossId} 层两次发送后次数仍未变化，已停止且不发送第三次`,
          "error",
        );
        return {
          state: currentState,
          result: {
            bossId,
            sends,
            status: "unknown",
            reason: error.message,
            stars: before.stars,
            attemptedCount: before.attemptedCount,
          },
        };
      }
      log(
        `第 ${bossId} 层结果不确定且复查次数未变化，按配置补触发一次：${error.message}`,
        "warning",
      );
    }
    if (sends < maxSends) await sleep(500);
  }

  return {
    state: currentState,
    result: {
      bossId,
      sends,
      status: "unknown",
      reason: "未知结果",
    },
  };
}

async function claimStarRewards(send, state, { settings, log, sleep }) {
  let currentState = state;
  const claimed = [];
  const rewards = [];
  if (!settings.autoClaim) {
    return { state: currentState, claimed, rewards, success: true };
  }

  for (let index = 0; index < NIGHTMARE_STAR_MILESTONES.length; index += 1) {
    const pending = pendingStarMilestones(currentState);
    if (pending.length === 0) break;
    const expected = pending[0];
    const beforeClaimed = new Set(currentState.claimedMilestoneIds);
    try {
      const response = await sendStarCommand(
        send,
        NIGHTMARE_STAR_COMMANDS.claimReward,
        {},
        15_000,
        {
          label: "星章领取",
          log,
          sleep,
        },
      );
      const responseRewards = Array.isArray(response?.reward)
        ? response.reward
        : [];
      rewards.push(...responseRewards);
      let latest = null;
      try {
        latest = await readStarState(send);
        currentState = latest.state;
      } catch {
        log(
          `星章领取成功但刷新状态失败，停止本轮继续领取，下次运行会重新核对：${rewardText(
            responseRewards,
          )}`,
          "warning",
        );
        claimed.push({
          id: expected.id,
          totalStars: expected.totalStars,
          currency: expected.currency,
          amount: expected.amount,
          rewards: responseRewards,
          recoveryRequired: true,
        });
        return { state: currentState, claimed, rewards, success: false };
      }
      const newlyClaimed = currentState.claimedMilestoneIds.filter(
        (id) => !beforeClaimed.has(id),
      );
      if (newlyClaimed.length === 0) {
        log(
          `星章领取响应成功，但 starRewardsClaimedMap 未变化，停止继续领取`,
          "warning",
        );
        return { state: currentState, claimed, rewards, success: false };
      }
      for (const id of newlyClaimed) {
        const milestone = NIGHTMARE_STAR_MILESTONES.find(
          (entry) => entry.id === id,
        );
        if (milestone) {
          claimed.push({
            ...milestone,
            rewards: responseRewards,
          });
        }
      }
      log(
        `星章领取成功：${newlyClaimed
          .map((id) => {
            const milestone = NIGHTMARE_STAR_MILESTONES.find(
              (entry) => entry.id === id,
            );
            return milestone
              ? `${milestone.totalStars}星${
                  NIGHTMARE_STAR_WHEELS[milestone.currency].label
                }章×${milestone.amount}`
              : `里程碑${id}`;
          })
          .join("、")}；${rewardText(responseRewards)}`,
        "success",
      );
    } catch (error) {
      let recovered = null;
      try {
        recovered = await readStarState(send);
        currentState = recovered.state;
      } catch {
        recovered = null;
      }
      const changed =
        recovered &&
        currentState.claimedMilestoneIds.some((id) => !beforeClaimed.has(id));
      if (changed) {
        const recoveredIds = currentState.claimedMilestoneIds.filter(
          (id) => !beforeClaimed.has(id),
        );
        for (const id of recoveredIds) {
          const milestone = NIGHTMARE_STAR_MILESTONES.find(
            (entry) => entry.id === id,
          );
          if (milestone) claimed.push({ ...milestone, recovered: true });
        }
        log(
          `星章领取结果曾不确定，复查确认已领取：${recoveredIds
            .map((id) => `里程碑${id}`)
            .join("、")}`,
          "warning",
        );
        continue;
      }
      log(`星章领取失败，已停止继续领取：${error.message}`, "error");
      return { state: currentState, claimed, rewards, success: false };
    }
    await sleep(300);
  }

  return { state: currentState, claimed, rewards, success: true };
}

function drawEnabled(settings, currency) {
  if (!settings.autoDraw) return false;
  if (currency === "copper") return settings.drawCopper;
  if (currency === "silver") return settings.drawSilver;
  return settings.drawGold;
}

async function drawWheel(send, state, { currency, settings, log, sleep }) {
  const wheel = NIGHTMARE_STAR_WHEELS[currency];
  let currentState = state;
  let draws = 0;
  let attemptsForCurrentDraw = 0;
  const rewards = [];
  const confIds = [];
  const unknownRetries = settings.unknownResultRetry;
  if (!drawEnabled(settings, currency)) {
    return { state: currentState, draws, rewards, confIds, success: true };
  }

  while (
    numberValue(currentState.items[wheel.itemId]) > 0 &&
    draws < settings.maxDrawsPerCurrency
  ) {
    const beforeCount = numberValue(currentState.items[wheel.itemId]);
    try {
      const response = await sendStarCommand(
        send,
        NIGHTMARE_STAR_COMMANDS.draw,
        { itemId: wheel.itemId },
        15_000,
        {
          label: `${wheel.label}星章抽奖`,
          log,
          sleep,
        },
      );
      const responseRewards = Array.isArray(response?.reward)
        ? response.reward
        : [];
      rewards.push(...responseRewards);
      if (Array.isArray(response?.confIdList)) {
        confIds.push(...response.confIdList);
      }
      let latest = null;
      try {
        latest = await readStarState(send);
        currentState = latest.state;
      } catch {
        const responseCount = optionalNumber(
          collectionValue(
            response?.roleNMExt?.hasKeyCntMap || {},
            wheel.itemId,
          ),
        );
        if (responseCount !== null && responseCount < beforeCount) {
          currentState = {
            ...currentState,
            items: {
              ...currentState.items,
              [wheel.itemId]: responseCount,
            },
          };
        } else {
          log(
            `${wheel.label}星章抽奖成功但无法复查剩余次数，已停止该罗盘：${rewardText(
              responseRewards,
            )}`,
            "error",
          );
          return {
            state: currentState,
            draws,
            rewards,
            confIds,
            success: false,
          };
        }
      }
      const afterCount = numberValue(currentState.items[wheel.itemId]);
      if (afterCount >= beforeCount) {
        if (attemptsForCurrentDraw < unknownRetries) {
          attemptsForCurrentDraw += 1;
          log(
            `${wheel.label}星章抽奖后次数未变化，按配置补触发一次`,
            "warning",
          );
          continue;
        }
        log(
          `${wheel.label}星章抽奖响应成功但剩余次数未变化，已停止该罗盘`,
          "error",
        );
        return {
          state: currentState,
          draws,
          rewards,
          confIds,
          success: false,
        };
      }
      draws += Math.max(1, beforeCount - afterCount);
      attemptsForCurrentDraw = 0;
      log(
        `${wheel.label}星章抽奖第 ${draws} 次：${rewardText(responseRewards)}，剩余 ${afterCount}`,
        "success",
      );
    } catch (error) {
      if (protocolError(error)) {
        log(
          `${wheel.label}星章抽奖被服务器拒绝，已停止该罗盘：${error.message}`,
          "error",
        );
        return {
          state: currentState,
          draws,
          rewards,
          confIds,
          success: false,
        };
      }
      let recovered = null;
      try {
        recovered = await readStarState(send);
        currentState = recovered.state;
      } catch {
        recovered = null;
      }
      const afterCount = numberValue(currentState.items[wheel.itemId]);
      if (recovered && afterCount < beforeCount) {
        draws += Math.max(1, beforeCount - afterCount);
        attemptsForCurrentDraw = 0;
        log(
          `${wheel.label}星章抽奖结果曾不确定，复查确认已消耗，剩余 ${afterCount}`,
          "warning",
        );
        await sleep(250);
        continue;
      }
      if (
        recovered &&
        afterCount === beforeCount &&
        attemptsForCurrentDraw < unknownRetries
      ) {
        attemptsForCurrentDraw += 1;
        log(
          `${wheel.label}星章抽奖结果不确定且次数未变化，按配置补触发一次：${error.message}`,
          "warning",
        );
        continue;
      }
      log(
        `${wheel.label}星章抽奖失败，已停止该罗盘且不盲目重发：${error.message}`,
        "error",
      );
      return {
        state: currentState,
        draws,
        rewards,
        confIds,
        success: false,
      };
    }
    await sleep(250);
  }

  if (
    numberValue(currentState.items[wheel.itemId]) > 0 &&
    draws >= settings.maxDrawsPerCurrency
  ) {
    log(
      `${wheel.label}星章仍有 ${currentState.items[wheel.itemId]} 个，达到单品质 ${settings.maxDrawsPerCurrency} 次上限后停止`,
      "warning",
    );
  }
  return { state: currentState, draws, rewards, confIds, success: true };
}

async function drawAllWheels(send, state, { settings, log, sleep }) {
  let currentState = state;
  const results = {};
  let success = true;
  for (const currency of ["copper", "silver", "gold"]) {
    const result = await drawWheel(send, currentState, {
      currency,
      settings,
      log,
      sleep,
    });
    currentState = result.state;
    results[currency] = result;
    if (!result.success) success = false;
  }
  return { state: currentState, results, success };
}

function summarizeResult({
  eligibility,
  initial,
  finalState,
  challenges,
  claimed,
  draws,
  hadErrors,
}) {
  const completedChallenges = challenges.filter((entry) =>
    ["completed", "completed-after-recovery"].includes(entry.status),
  );
  const failedChallenges = challenges.filter((entry) =>
    ["error", "unknown"].includes(entry.status),
  );
  const starDistribution = completedChallenges.reduce(
    (counts, entry) => {
      const stars = Math.min(3, Math.max(0, numberValue(entry.stars)));
      counts[stars] += 1;
      return counts;
    },
    { 0: 0, 1: 0, 2: 0, 3: 0 },
  );
  const distributionText = [3, 2, 1, 0]
    .filter((stars) => starDistribution[stars] > 0)
    .map((stars) => `${stars}星${starDistribution[stars]}层`)
    .join("，");
  const stars = finalState.totalStars;
  const challengeText =
    completedChallenges.length === 0 && failedChallenges.length === 0
      ? "无新挑战"
      : `挑战完成 ${completedChallenges.length} 层${
          distributionText ? `（${distributionText}）` : ""
        }${
          failedChallenges.length > 0
            ? `，失败 ${failedChallenges.length} 层`
            : ""
        }`;
  const claimText =
    claimed.length === 0 ? "无星章领取" : `领取 ${claimed.length} 个里程碑`;
  const drawCount = Object.values(draws).reduce(
    (total, entry) => total + numberValue(entry.draws),
    0,
  );
  return `${eligibility.eligible ? "已通关普通十殿第8层" : "无普通第8层资格"}；初始${initial.totalStars}星，当前${stars}星；${challengeText}；${claimText}；抽奖 ${drawCount} 次；剩余铜/银/金星章 ${finalState.items[36997]}/${finalState.items[36998]}/${finalState.items[36999]}；${hadErrors ? "存在需要复查的步骤" : "流程完成"}`;
}

/**
 * Run the weekly star challenge for one live account connection.
 * The caller owns connection, account locks and role identity verification.
 */
export async function runNightmareStarChallenge(
  send,
  {
    roleId,
    expectedRoleId = null,
    settings,
    log = () => {},
    sleep = sleepWith,
    now = new Date(),
    delayMs = 2500,
  } = {},
) {
  const options = normalizeNightmareStarSettings(settings);
  const sendCommand = (cmd, params, timeout) => send(cmd, params, timeout);
  const initialRead = await readStarState(sendCommand);
  let state = initialRead.state;
  const initial = {
    totalStars: state.totalStars,
    layers: state.layers,
    items: state.items,
  };
  log(
    `星级挑战初始状态：${state.totalStars} 星，重置时间 ${
      state.resetAt || "未知"
    }，铜/银/金星章 ${state.items[36997]}/${state.items[36998]}/${state.items[36999]}`,
    "info",
  );

  const hasExistingProgress =
    state.totalStars > 0 ||
    Object.keys(state.layers).some(
      (bossId) => numberValue(state.layers[bossId].attemptedCount) > 0,
    ) ||
    Object.values(state.items).some((count) => numberValue(count) > 0) ||
    pendingStarMilestones(state).length > 0;
  let eligibility = {
    eligible: false,
    maxLevel: 0,
    weekKey: getNightmareWeekKey(now),
  };
  try {
    const normalResponse = await sendCommand(
      NIGHTMARE_STAR_COMMANDS.getRoleInfo,
      { roleId: numberValue(roleId) },
      15_000,
    );
    const liveRoleId = optionalNumber(
      normalResponse?.nightMareData?.roleId || normalResponse?.roleId,
    );
    if (
      expectedRoleId != null &&
      liveRoleId != null &&
      String(liveRoleId) !== String(expectedRoleId)
    ) {
      const identityError = new Error(
        `星级挑战角色不匹配：预期 ${expectedRoleId}，实际 ${liveRoleId}`,
      );
      identityError.roleIdentityMismatch = true;
      throw identityError;
    }
    eligibility = extractNightmareStarEligibility(normalResponse, { now });
  } catch (error) {
    if (error.roleIdentityMismatch || !hasExistingProgress) throw error;
    log(
      `读取普通十殿资格失败，但账号已有星级进度，继续核验领奖和罗盘：${error.message}`,
      "warning",
    );
  }
  log(
    `普通十殿资格：${
      eligibility.eligible
        ? `本周已通关第 ${eligibility.maxLevel} 层`
        : `本周最高第 ${eligibility.maxLevel || 0} 层，未通关第 8 层`
    }`,
    eligibility.eligible ? "success" : "info",
  );

  if (!eligibility.eligible && !hasExistingProgress) {
    const summary = summarizeResult({
      eligibility,
      initial,
      finalState: state,
      challenges: [],
      claimed: [],
      draws: {},
      hadErrors: false,
    });
    return {
      success: true,
      status: "ineligible",
      skipped: true,
      eligible: false,
      summary,
      initial,
      state,
      challenges: [],
      claimedMilestones: [],
      claimRewards: [],
      draws: {},
    };
  }

  let presets = {};
  let currentTeam = null;
  if (eligibility.eligible && options.challengeEnabled) {
    try {
      const presetResponse = await sendCommand(
        NIGHTMARE_STAR_COMMANDS.getPresetTeams,
        {
          types: [...NIGHTMARE_STAR_LAYERS].map(nightmareStarPresetTeamType),
        },
        12_000,
      );
      presets = extractNightmareStarPresetTeams(presetResponse);
    } catch (error) {
      log(
        `读取星级预设阵容失败，将尝试回退当前主力阵容：${error.message}`,
        "warning",
      );
    }
    try {
      const roleResponse = await sendCommand(
        NIGHTMARE_STAR_COMMANDS.getCurrentRole,
        {},
        12_000,
      );
      currentTeam = extractNightmareStarCurrentTeam(roleResponse);
    } catch (error) {
      log(`读取当前主力阵容失败：${error.message}`, "warning");
    }
  }

  const challenges = [];
  const unresolved = [];
  let challengeErrors = 0;
  if (eligibility.eligible && options.challengeEnabled) {
    for (const bossId of NIGHTMARE_STAR_LAYERS) {
      const currentLayer = state.layers[bossId];
      if (currentLayer.attemptedCount > 0 || currentLayer.stars > 0) {
        log(
          `第 ${bossId} 层本周已有挑战记录（次数 ${currentLayer.attemptedCount}，星级 ${currentLayer.stars}），跳过`,
          "info",
        );
        challenges.push({
          bossId,
          sends: 0,
          status: "skipped",
          stars: currentLayer.stars,
          attemptedCount: currentLayer.attemptedCount,
        });
        continue;
      }
      const teamType = nightmareStarPresetTeamType(bossId);
      const presetTeam = presets[teamType];
      let team = presetTeam
        ? {
            ...presetTeam,
            lordWeaponId:
              presetTeam.lordWeaponId ?? currentTeam?.lordWeaponId ?? 0,
            petUId: presetTeam.petUId ?? currentTeam?.petUId ?? "",
          }
        : null;
      if (!team) {
        team = currentTeam;
        if (team?.battleTeam && Object.keys(team.battleTeam).length > 0) {
          log(
            `第 ${bossId} 层未找到预设 ${teamType}，回退当前主力阵容`,
            "warning",
          );
        }
      }
      if (!team?.battleTeam || Object.keys(team.battleTeam).length === 0) {
        log(`第 ${bossId} 层没有可用阵容，跳过`, "error");
        challengeErrors += 1;
        unresolved.push({ bossId, reason: "没有可用阵容" });
        challenges.push({
          bossId,
          sends: 0,
          status: "error",
          reason: "没有可用阵容",
        });
        continue;
      }
      const outcome = await challengeLayer(sendCommand, {
        bossId,
        state,
        team,
        settings: options,
        log,
        sleep,
      });
      state = outcome.state;
      challenges.push(outcome.result);
      if (
        outcome.result.status === "unknown" ||
        outcome.result.status === "error"
      ) {
        challengeErrors += 1;
        unresolved.push({
          bossId,
          reason: outcome.result.reason || outcome.result.status,
        });
      }
      await sleep(delayMs);
    }
  } else {
    log(
      eligibility.eligible
        ? "自动挑战已关闭，只执行星章领取和罗盘抽奖"
        : "普通第8层资格不足，只核验已有的星章和罗盘进度",
      "info",
    );
  }

  let latest = null;
  try {
    latest = await readStarState(sendCommand);
    state = latest.state;
  } catch (error) {
    log(
      `挑战后刷新星级状态失败，后续领奖/抽奖将在现有状态上谨慎执行：${error.message}`,
      "warning",
    );
  }

  const claim = await claimStarRewards(sendCommand, state, {
    settings: options,
    log,
    sleep,
  });
  state = claim.state;

  const draw = await drawAllWheels(sendCommand, state, {
    settings: options,
    log,
    sleep,
  });
  state = draw.state;

  try {
    latest = await readStarState(sendCommand);
    state = latest.state;
  } catch {
    // Preserve the last confirmed state when the final read fails.
  }

  const hadErrors =
    challengeErrors > 0 ||
    unresolved.length > 0 ||
    !claim.success ||
    !draw.success;
  const summary = summarizeResult({
    eligibility,
    initial,
    finalState: state,
    challenges,
    claimed: claim.claimed,
    draws: draw.results,
    hadErrors,
  });
  return {
    success: !hadErrors,
    status: hadErrors ? "warning" : "success",
    skipped: false,
    eligible: eligibility.eligible,
    maxLevel: eligibility.maxLevel,
    weekKey: eligibility.weekKey,
    summary,
    initial,
    state,
    challenges,
    unresolved,
    claimedMilestones: claim.claimed,
    claimRewards: claim.rewards,
    draws: draw.results,
  };
}

export function getNightmareStarAccountIds(teams = []) {
  return [
    ...new Set(
      teams
        .filter((team) => team?.enabled !== false)
        .flatMap((team) =>
          (team?.members || []).map((member) => String(member?.tokenId || "")),
        )
        .filter(Boolean),
    ),
  ];
}
