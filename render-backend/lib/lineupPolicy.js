#!/usr/bin/env node
/**
 * Offline research prototype for the luoluo lineup policy.
 * Pure functions only: no network, no game writes, no NAS dependencies.
 */

export const RED = 6;
export const ORANGE = 5;

function equipmentParts(hero) {
  const equipment = hero?.equipment || {};
  return [1, 2, 3, 4].map(
    (part) => equipment[String(part)] || equipment[part] || null,
  );
}

/**
 * Reproduce the anchors written by luoluo-lineup v1:
 *   key = `${part}-${face}-${slot}` (face 1 = raw quenches, face 2 = raw quenches2)
 *   value = `${attrId}:${attrNum}`
 * Only red (colorId 6) and orange (colorId 5) with a non-zero attr are retained.
 */
export function extractAnchors(hero) {
  const result = { times: [0, 0, 0, 0], red: {}, orange: {} };
  for (const [partIndex, equipment] of equipmentParts(hero).entries()) {
    const part = partIndex + 1;
    result.times[partIndex] = Number(equipment?.quenchTimes) || 0;
    for (const [field, face] of [
      ["quenches", 1],
      ["quenches2", 2],
    ]) {
      const entries = equipment?.[field];
      if (!entries || typeof entries !== "object") continue;
      for (const [slot, entry] of Object.entries(entries)) {
        if (!entry || !entry.colorId || !entry.attrId || !entry.attrNum)
          continue;
        const anchor = `${part}-${face}-${slot}`;
        const value = `${entry.attrId}:${entry.attrNum}`;
        if (entry.colorId === RED) result.red[anchor] = value;
        else if (entry.colorId === ORANGE) result.orange[anchor] = value;
      }
    }
  }
  return result;
}

/**
 * Intended comparator recovered from decompiled _anon_4870.
 * The decompiler emitted an early return in the function body; this implementation
 * models the substantive comparison block after that artifact.
 */
export function compareAnchors(target, candidate) {
  const out = {
    redHits: 0,
    orangeHits: 0,
    redSame: false,
    orangeSame: false,
    redPieces: 0,
    orangePieces: 0,
    pieceDiffs: [0, 0, 0, 0],
    timePenalty: 0,
    boundedPositiveDeltas: 0,
    targetRedCount: Object.keys(target?.red || {}).length,
    targetOrangeCount: Object.keys(target?.orange || {}).length,
  };
  if (!target || !candidate) return out;

  const redParts = new Set();
  for (const [anchor, value] of Object.entries(target.red || {})) {
    if (candidate.red?.[anchor] === value) {
      out.redHits += 1;
      redParts.add(anchor.split("-")[0]);
    }
  }
  const orangeParts = new Set();
  for (const [anchor, value] of Object.entries(target.orange || {})) {
    if (candidate.orange?.[anchor] === value) {
      out.orangeHits += 1;
      orangeParts.add(anchor.split("-")[0]);
    }
  }
  out.redPieces = redParts.size;
  out.orangePieces = orangeParts.size;

  out.redSame =
    out.targetRedCount === 0 ||
    (out.redHits === out.targetRedCount &&
      Object.keys(candidate.red || {}).length === out.targetRedCount);
  out.orangeSame =
    out.targetOrangeCount === 0 ||
    (out.orangeHits === out.targetOrangeCount &&
      Object.keys(candidate.orange || {}).length === out.targetOrangeCount);

  for (let i = 0; i < 4; i++) {
    const wanted = Number(target.times?.[i]) || 0;
    const offered = Number(candidate.times?.[i]) || 0;
    const delta = offered - wanted;
    out.pieceDiffs[i] = delta;
    out.timePenalty += Math.abs(delta) / (wanted + 1000);
    if (delta >= 0 && delta <= 200) out.boundedPositiveDeltas += 1;
  }
  return out;
}

/**
 * NAS policy v1. This is an explicit, explainable heuristic inspired by the
 * script's preference order; it is not claimed to be the dormant script's exact
 * score. Exact anchor matches dominate; inactive-face and generic progress only
 * break ties. The time penalty is a small secondary preference only.
 */
export function scorePair(target, candidate, weights = {}) {
  const w = {
    redExact: 10000,
    redSame: 5000,
    orangeExact: 1000,
    orangeSame: 500,
    redPart: 100,
    orangePart: 10,
    boundedDelta: -2,
    timePenalty: -1,
    ...weights,
  };
  const cmp = compareAnchors(target, candidate);
  const total =
    cmp.redHits * w.redExact +
    (cmp.redSame ? w.redSame : 0) +
    cmp.orangeHits * w.orangeExact +
    (cmp.orangeSame ? w.orangeSame : 0) +
    cmp.redPieces * w.redPart +
    cmp.orangePieces * w.orangePart +
    cmp.boundedPositiveDeltas * w.boundedDelta +
    cmp.timePenalty * w.timePenalty;
  // Secondary signals only break ties between equal red/orange anchor scores.
  // Trump has no direct setter, while artifact/pearl have cleanup costs.
  let tieBreaker = 0;
  if (
    Number(target?.trumpId) > 0 &&
    Number(candidate?.trumpId) === Number(target.trumpId)
  ) {
    tieBreaker += 30;
  }
  if (
    Number(target?.artifactId) > 0 &&
    Number(candidate?.artifactId) === Number(target.artifactId)
  ) {
    tieBreaker += 8;
  }
  if (
    Number(target?.pearlId) > 0 &&
    Number(candidate?.pearlId) === Number(target.pearlId)
  ) {
    tieBreaker += 4;
  }
  return {
    total: Number(total.toFixed(6)),
    tieBreaker,
    breakdown: cmp,
    weights: w,
  };
}

/**
 * Evaluate every permitted transposition in a current identity -> bundle mapping.
 * This is the first NAS-safe planning surface: it returns a preview and never writes.
 */
export function rankSingleSwaps({
  identities,
  templates,
  bundles,
  current,
  locked = [],
  weights = {},
}) {
  const lockedSet = new Set(locked.map(String));
  const pairCache = new Map();
  function pair(identity, bundleId) {
    const key = `${identity}\u0000${bundleId}`;
    if (!pairCache.has(key)) {
      pairCache.set(
        key,
        scorePair(templates[identity], bundles[bundleId], weights),
      );
    }
    return pairCache.get(key);
  }
  const rows = [];
  for (let x = 0; x < identities.length; x++) {
    for (let y = x + 1; y < identities.length; y++) {
      const a = String(identities[x]);
      const b = String(identities[y]);
      if (lockedSet.has(a) || lockedSet.has(b)) continue;
      if (!current[a] || !current[b]) continue;
      const beforeA = pair(a, current[a]);
      const beforeB = pair(b, current[b]);
      const afterA = pair(a, current[b]);
      const afterB = pair(b, current[a]);
      const delta = Number(
        (afterA.total + afterB.total - (beforeA.total + beforeB.total)).toFixed(
          6,
        ),
      );
      rows.push({
        heroA: a,
        heroB: b,
        bundleA: current[a],
        bundleB: current[b],
        delta,
        before: { heroA: beforeA, heroB: beforeB },
        after: { heroA: afterA, heroB: afterB },
        reason: explainSwap(afterA, afterB, beforeA, beforeB),
      });
    }
  }
  rows.sort(
    (a, b) =>
      b.delta - a.delta ||
      a.heroA.localeCompare(b.heroA) ||
      a.heroB.localeCompare(b.heroB),
  );
  return rows;
}

function explainSwap(afterA, afterB, beforeA, beforeB) {
  const parts = [];
  const dRed =
    afterA.breakdown.redHits +
    afterB.breakdown.redHits -
    (beforeA.breakdown.redHits + beforeB.breakdown.redHits);
  const dOrange =
    afterA.breakdown.orangeHits +
    afterB.breakdown.orangeHits -
    (beforeA.breakdown.orangeHits + beforeB.breakdown.orangeHits);
  const dPenalty =
    afterA.breakdown.timePenalty +
    afterB.breakdown.timePenalty -
    (beforeA.breakdown.timePenalty + beforeB.breakdown.timePenalty);
  if (dRed) parts.push(`红色精确命中${dRed > 0 ? "+" : ""}${dRed}`);
  if (dOrange) parts.push(`橙色精确命中${dOrange > 0 ? "+" : ""}${dOrange}`);
  if (dPenalty)
    parts.push(`淬炼次数偏差${dPenalty > 0 ? "+" : ""}${dPenalty.toFixed(4)}`);
  return parts.length ? parts.join("，") : "仅排序项发生细微变化";
}

/**
 * Exact maximum-score selection of one distinct bundle per template.
 * Number of templates (K) is small (active lineup, typically <= 10), while the
 * candidate bundle list may contain the whole roster. Complexity O(N * 2^K * K).
 */
export function solveAssignment({ templates, bundles, weights = {} }) {
  const templateIds = Object.keys(templates);
  if (templateIds.length > 12)
    throw new Error("too many templates for subset DP");
  const bundleIds = Object.keys(bundles);
  if (bundleIds.length < templateIds.length)
    throw new Error("not enough bundles");
  const full = (1 << templateIds.length) - 1;
  const dp = Array.from({ length: full + 1 }, () => null);
  dp[0] = { score: 0, tieBreaker: 0, assign: {} };
  for (const bundleId of bundleIds) {
    const next = dp.map((state) =>
      state
        ? {
            score: state.score,
            tieBreaker: state.tieBreaker,
            assign: { ...state.assign },
          }
        : null,
    );
    for (let mask = 0; mask <= full; mask++) {
      const state = dp[mask];
      if (!state) continue;
      for (let i = 0; i < templateIds.length; i++) {
        if (mask & (1 << i)) continue;
        const identity = templateIds[i];
        const scored = scorePair(
          templates[identity],
          bundles[bundleId],
          weights,
        );
        const pairTie =
          scored.tieBreaker + (String(identity) === String(bundleId) ? 2 : 0);
        const newMask = mask | (1 << i);
        const candidate = {
          score: state.score + scored.total,
          tieBreaker: state.tieBreaker + pairTie,
          assign: { ...state.assign, [identity]: bundleId },
        };
        const old = next[newMask];
        if (
          !old ||
          candidate.score > old.score + 1e-9 ||
          (Math.abs(candidate.score - old.score) <= 1e-9 &&
            candidate.tieBreaker > old.tieBreaker + 1e-9)
        ) {
          next[newMask] = candidate;
        }
      }
    }
    for (let mask = 0; mask <= full; mask++) dp[mask] = next[mask];
  }
  const best = dp[full];
  if (!best) throw new Error("assignment infeasible");
  return {
    total: Number(best.score.toFixed(6)),
    tieBreaker: best.tieBreaker,
    assignment: best.assign,
    pairScores: Object.fromEntries(
      Object.entries(best.assign).map(([identity, bundleId]) => [
        identity,
        scorePair(templates[identity], bundles[bundleId], weights),
      ]),
    ),
  };
}

/**
 * Realize target identity -> bundle ownership using the minimum transpositions.
 * Every returned pair is a legal hero_exchange heroId/targetHeroId payload.
 * currentOwners maps all identities to their current bundle id; identities absent
 * from desired.assignment simply keep/skip their bundles as spare holders.
 */
export function buildSwapPlan({ currentOwners, desiredAssignment }) {
  const owners = { ...currentOwners }; // identity -> bundle
  const holderOf = (bundleId) =>
    Object.keys(owners).find((identity) => owners[identity] === bundleId);
  const swaps = [];
  for (const identity of Object.keys(desiredAssignment)) {
    const wantedBundle = desiredAssignment[identity];
    if (owners[identity] === wantedBundle) continue;
    const holder = holderOf(wantedBundle);
    if (!holder)
      throw new Error(`bundle ${wantedBundle} has no current holder`);
    const displacedBundle = owners[identity];
    [owners[identity], owners[holder]] = [owners[holder], owners[identity]];
    swaps.push({
      heroId: Number(identity),
      targetHeroId: Number(holder),
      movesBundle: wantedBundle,
      displacedBundle,
    });
  }
  for (const [identity, wantedBundle] of Object.entries(desiredAssignment)) {
    if (owners[identity] !== wantedBundle) {
      throw new Error(
        `swap plan did not place bundle ${wantedBundle} on identity ${identity}`,
      );
    }
  }
  return { swaps, finalOwners: owners };
}
