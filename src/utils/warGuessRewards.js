export const WAR_GUESS_STATE_CLAIMABLE = 2;
export const WAR_GUESS_STATE_CLAIMED = 3;

const WAR_GUESS_REWARD_ITEM_NAMES = Object.freeze({
  2101: "助威币",
});

function collectionValues(value) {
  if (Array.isArray(value)) return value;
  if (value instanceof Map) return [...value.values()];
  if (value && typeof value === "object") return Object.values(value);
  return [];
}

export function getWarGuessEntries(response) {
  return collectionValues(response?.guessLegionList)
    .map((entry) =>
      entry instanceof Map ? Object.fromEntries(entry.entries()) : entry,
    )
    .filter((entry) => entry && typeof entry === "object");
}

export function getClaimableWarGuessRewards(response) {
  const seen = new Set();
  return getWarGuessEntries(response).filter((entry) => {
    const guessId = Number(entry.guessId || 0);
    const legionId = Number(entry.id || 0);
    const state = Number(entry.state);
    if (
      state !== WAR_GUESS_STATE_CLAIMABLE ||
      !Number.isFinite(guessId) ||
      guessId <= 0 ||
      !Number.isFinite(legionId) ||
      legionId <= 0 ||
      seen.has(guessId)
    ) {
      return false;
    }
    seen.add(guessId);
    return true;
  });
}

export function summarizeWarGuessRewards(rewards = []) {
  const totals = new Map();
  for (const reward of rewards) {
    const type = Number(reward?.type || 0);
    const itemId = Number(reward?.itemId || 0);
    const value = Number(reward?.value || 0);
    if (!Number.isFinite(value) || value <= 0) continue;
    const key = `${type}:${itemId}`;
    totals.set(key, (totals.get(key) || 0) + value);
  }
  return [...totals.entries()]
    .map(([key, value]) => {
      const itemId = Number(key.split(":")[1]);
      return `${WAR_GUESS_REWARD_ITEM_NAMES[itemId] || `物品${itemId}`} ×${value}`;
    })
    .join("，");
}

function isAlreadyClaimedError(error) {
  return /1000020|700020|12000116/.test(String(error?.message || error || ""));
}

/**
 * Claim every monthly war cheering reward whose server state is claimable,
 * then query the list again and use that state as the final authority.
 */
export async function claimWarGuessRewards(send) {
  const before = await send("warguess_getguessinfo", {}, 8000);
  const claimable = getClaimableWarGuessRewards(before);
  if (claimable.length === 0) {
    return {
      success: true,
      status: "info",
      claimedCount: 0,
      remainingCount: 0,
      rewards: [],
      message: "当前没有待领取的月赛助威奖励",
    };
  }

  const rewards = [];
  const errors = [];
  for (const entry of claimable) {
    try {
      const response = await send(
        "warguess_guessclaim",
        {
          guessId: Number(entry.guessId),
          legionId: Number(entry.id),
        },
        8000,
      );
      if (Array.isArray(response?.reward)) rewards.push(...response.reward);
    } catch (error) {
      if (!isAlreadyClaimedError(error))
        errors.push(String(error.message || error));
    }
  }

  let after = null;
  try {
    after = await send("warguess_getguessinfo", {}, 8000);
  } catch (error) {
    errors.push(`领取后复核失败：${error.message}`);
  }

  const remaining = after ? getClaimableWarGuessRewards(after) : [];
  if (!after) {
    return {
      success: false,
      status: "warning",
      claimedCount: rewards.length > 0 ? claimable.length : 0,
      remainingCount: claimable.length,
      rewards,
      errors,
      message: `已提交 ${claimable.length} 项月赛助威奖励领取，但无法复核结果`,
    };
  }

  const claimedCount = Math.max(0, claimable.length - remaining.length);
  const rewardSummary = summarizeWarGuessRewards(rewards);
  const success = remaining.length === 0;
  return {
    success,
    status: success ? (errors.length > 0 ? "warning" : undefined) : "warning",
    claimedCount,
    remainingCount: remaining.length,
    rewards,
    errors,
    message: success
      ? `月赛助威奖励领取完成 ${claimedCount} 项${
          rewardSummary ? `：${rewardSummary}` : ""
        }`
      : `月赛助威奖励仍有 ${remaining.length} 项待领取${
          errors.length > 0 ? `；${errors[0]}` : ""
        }`,
  };
}
