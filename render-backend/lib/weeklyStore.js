const WEEKLY_STORE_ACTIVITY_TYPE = 4;

export const WEEKLY_STORE_PROTOCOLS = Object.freeze([
  {
    key: "recruit",
    label: "招募周",
    detectionActivityIds: Object.freeze([6]),
    claims: Object.freeze([
      Object.freeze({
        activityId: 6,
        label: "招募周限时商店",
        goods: Object.freeze({
          activityId: 6,
          goodsIndex: 0,
          buyNum: 1,
        }),
      }),
    ]),
  },
  {
    key: "box",
    label: "宝箱周",
    detectionActivityIds: Object.freeze([7]),
    claims: Object.freeze([
      Object.freeze({
        activityId: 7,
        label: "宝箱周限时商店",
        goods: Object.freeze({
          activityId: 7,
          goodsIndex: 0,
          buyNum: 1,
        }),
      }),
    ]),
  },
  {
    key: "black_market",
    label: "江湖黑市周",
    detectionActivityIds: Object.freeze([9]),
    claims: Object.freeze([
      Object.freeze({
        activityId: 9,
        label: "江湖黑市",
        goods: Object.freeze({
          activityId: 9,
          goodsIndex: 0,
          buyNum: 1,
        }),
      }),
      Object.freeze({
        activityId: 5,
        label: "金砖商店",
        goods: Object.freeze({
          activityId: 5,
          goodsIndex: 0,
          buyNum: 1,
        }),
      }),
    ]),
  },
]);

function collectionValue(collection, key) {
  if (!collection) return undefined;
  if (collection instanceof Map) {
    if (collection.has(key)) return collection.get(key);
    const stringKey = String(key);
    if (collection.has(stringKey)) return collection.get(stringKey);
    const numberKey = Number(key);
    if (Number.isFinite(numberKey) && collection.has(numberKey)) {
      return collection.get(numberKey);
    }
    return undefined;
  }
  return collection[key];
}

function activityRoot(response) {
  if (response?._data?.activity) return response._data.activity;
  if (response?.activity?.activity) return response.activity;
  if (response?.activity) return response.activity;
  return response;
}

function activityList(root) {
  const list = collectionValue(root, "activity");
  if (Array.isArray(list)) return list;
  if (list instanceof Map) return [...list.values()];
  if (list && typeof list === "object") return Object.values(list);
  return [];
}

export function getWeeklyActivityEntries(response) {
  return activityList(activityRoot(response));
}

/**
 * Detect the active weekly activity that has its own limited-time store.
 *
 * Weekly activity type 4 is shared by several stores, so the detection IDs and
 * each claim activity ID are the stable discriminators.
 */
export function detectWeeklyStoreState(response) {
  const root = activityRoot(response);
  const activities = getWeeklyActivityEntries(response);
  const weeklyProtocol = WEEKLY_STORE_PROTOCOLS.find((candidate) =>
    candidate.detectionActivityIds.some((activityId) =>
      activities.some((activity) => Number(activity?.id) === activityId),
    ),
  );

  if (!weeklyProtocol) {
    return {
      key: null,
      supported: false,
      active: false,
      complete: false,
      label: "",
      claims: [],
    };
  }

  const claims = weeklyProtocol.claims.map((claim) => {
    const activity = activities.find(
      (candidate) => Number(candidate?.id) === claim.activityId,
    );
    const storeInfo = collectionValue(
      collectionValue(root, "myStoreInfo"),
      claim.activityId,
    );
    const goodsState = collectionValue(storeInfo, "complete");
    return {
      activityId: claim.activityId,
      label: claim.label,
      goods: { ...claim.goods },
      present: Boolean(activity),
      active: Number(activity?.type) === WEEKLY_STORE_ACTIVITY_TYPE,
      complete:
        Number(collectionValue(goodsState, claim.goods.goodsIndex) || 0) > 0,
    };
  });
  const activeClaims = claims.filter((claim) => claim.active);

  return {
    key: weeklyProtocol.key,
    supported: true,
    active: activeClaims.length > 0,
    complete:
      activeClaims.length > 0 && activeClaims.every((claim) => claim.complete),
    label: weeklyProtocol.label,
    claims,
  };
}
