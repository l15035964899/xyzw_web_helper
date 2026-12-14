import {
  ApexAction,
  apexCooldownLeft,
  isApexRateLimited,
  runApexAction,
} from "../../src/utils/apexRateLimit.js";
import {
  ApexScheduleStatus,
  calibrateServerTime,
  getAdvanceNum,
  getCurrentRounds,
  getCurrentSeason,
  getGuessTabs,
} from "../../src/utils/apexRules.js";

const TIMEOUT_MS = 8_000;
const MAX_PAGES = 12;
const READ_MAX_RETRY = 1;

function resolveOpenGuesses(nowMs) {
  const season = getCurrentSeason(nowMs);
  if (season <= 0) return [];
  const rounds = [];
  for (const round of getCurrentRounds(season, nowMs)) {
    const tabs = getGuessTabs(round, season, nowMs).filter(
      (tab) =>
        tab.state === ApexScheduleStatus.Unlocked ||
        tab.state === ApexScheduleStatus.Locked,
    );
    if (tabs.length > 0) rounds.push({ season, round, tabs });
  }
  return rounds;
}

function guessedIdsFor(guessMap, scheduleId) {
  const value = guessMap?.[scheduleId];
  const values = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? Object.values(value)
      : [];
  return new Set(values.map(String));
}

function pickTeam(team0, team1, guessedTeamIds) {
  const firstGuessed = guessedTeamIds.has(String(team0.teamId));
  const secondGuessed = guessedTeamIds.has(String(team1.teamId));
  if (firstGuessed) return secondGuessed ? null : team1;
  if (secondGuessed) return team0;
  return Number(team0.cheerCnt) >= Number(team1.cheerCnt) ? team0 : team1;
}

/**
 * Run one account's Apex guesses using the same opening rules as the browser UI.
 * @param {Function} send Game command transport.
 * @param {object} [options] Logging, clock and test injection hooks.
 * @param {Function} [options.log] Progress logger.
 * @param {Function} [options.now] Local clock provider.
 * @param {Function} [options.resolveRounds] Open-round resolver.
 * @param {Function} [options.advanceNumFor] Stage quota resolver.
 * @param {Function} [options.actionRunner] Apex rate-limited action runner.
 * @returns {Promise<object>} Task result for the server task logger.
 */
export async function runApexGuessForClient(
  send,
  {
    log = () => {},
    now = () => Date.now(),
    resolveRounds = resolveOpenGuesses,
    advanceNumFor = getAdvanceNum,
    actionRunner = runApexAction,
  } = {},
) {
  const sendApex = (action, cmd, params, maxRetry) =>
    actionRunner(
      action,
      (queuedMs) => send(cmd, params, TIMEOUT_MS + queuedMs),
      { maxRetry },
    );

  const roleResponse = await sendApex(
    ApexAction.READ,
    "apex_getroleinfo",
    {},
    READ_MAX_RETRY,
  );
  const apexInfo = roleResponse?.apexRoleInfo || {};
  const guessMap = apexInfo.guessMap || {};
  const serverNow = calibrateServerTime(now(), apexInfo.resetTime?.day);
  const openRounds = resolveRounds(serverNow);
  if (openRounds.length === 0) {
    return {
      cmd: "batchApexGuess",
      success: true,
      status: "info",
      skipped: true,
      message: "当前无开放的逐鹿盐山竞猜阶段，跳过",
    };
  }

  let successCount = 0;
  let skipCount = 0;
  let failCount = 0;
  let abortedByRateLimit = false;

  for (const open of openRounds) {
    if (abortedByRateLimit) break;
    log(
      `第 ${open.season} 赛季第 ${open.round} 期，开放竞猜 ${open.tabs.length} 个阶段`,
    );
    for (const tab of open.tabs) {
      if (abortedByRateLimit) break;
      const advanceNum = advanceNumFor(open.round, open.season, tab.stage);
      const guessedTeamIds = guessedIdsFor(guessMap, tab.scheduleId);
      if (advanceNum > 0 && guessedTeamIds.size >= advanceNum) {
        skipCount += 1;
        continue;
      }

      const groups = [];
      let last = false;
      for (let page = 0; page < MAX_PAGES && !last; page += 1) {
        const response = await sendApex(
          ApexAction.READ,
          "apex_getguesslist",
          { scheduleId: tab.scheduleId, idx: groups.length },
          READ_MAX_RETRY,
        );
        const pageGroups = response?.apexGuessList || [];
        if (pageGroups.length === 0) break;
        groups.push(...pageGroups);
        last = response?.last === true;
      }
      if (groups.length === 0) {
        log(`${tab.title} 没有可读取的对阵数据`, "warning");
        continue;
      }
      log(`${tab.title} 共 ${groups.length} 组对阵`);

      for (const group of groups) {
        if (advanceNum > 0 && guessedTeamIds.size >= advanceNum) break;
        const [team0, team1] = group;
        if (!team0 || !team1) continue;
        const pick = pickTeam(team0, team1, guessedTeamIds);
        if (!pick) {
          skipCount += 1;
          continue;
        }
        try {
          await actionRunner(
            ApexAction.GUESS,
            (queuedMs) =>
              send(
                "apex_guess",
                { teamId: pick.teamId },
                TIMEOUT_MS + queuedMs,
              ),
            {
              onWait: (ms) =>
                log(
                  `竞猜遇到服务器限流，等待 ${Math.ceil(ms / 1000)} 秒后重试`,
                  "warning",
                ),
            },
          );
          guessedTeamIds.add(String(pick.teamId));
          successCount += 1;
          log(
            `${tab.title} 竞猜 ${pick.name || pick.teamId}（助威 ${Number(pick.cheerCnt) || 0}）`,
            "success",
          );
        } catch (error) {
          failCount += 1;
          log(`${tab.title} 竞猜失败：${error.message}`, "error");
          if (isApexRateLimited(error)) {
            abortedByRateLimit = true;
            log(
              `连续被服务器限流，约 ${Math.ceil(
                apexCooldownLeft(ApexAction.GUESS) / 1000,
              )} 秒后可继续，本次中止剩余竞猜`,
              "warning",
            );
            break;
          }
        }
      }
    }
  }

  const summary = `竞猜完成：成功 ${successCount}，跳过 ${skipCount}，失败 ${failCount}`;
  if (abortedByRateLimit) {
    return {
      cmd: "batchApexGuess",
      success: false,
      status: "warning",
      deferred: true,
      message: `${summary}；服务器限流，未完成部分等待下次执行续押`,
    };
  }
  return {
    cmd: "batchApexGuess",
    success: failCount === 0,
    status: failCount === 0 ? "success" : "warning",
    message: summary,
  };
}
