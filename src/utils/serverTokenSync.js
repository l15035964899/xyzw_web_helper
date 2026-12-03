import { expectedRoleIdFromToken } from "./roleIdentity.js";
import { createBrowserTokenValue } from "./serverTaskToken.js";

function tryJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizePayload(value) {
  return {
    roleToken: value.roleToken,
    roleId: value.roleId ?? null,
    sessId: value.sessId ?? null,
    connId: value.connId ?? null,
    isRestore: value.isRestore ?? 0,
  };
}

function canonicalRoleId(token) {
  const expectedRoleId = expectedRoleIdFromToken(token);
  if (expectedRoleId) return expectedRoleId;
  try {
    const parsed = decodeLocalTokenPayload(token?.token);
    return String(token?.roleId ?? parsed.roleId ?? "") || null;
  } catch {
    return token?.roleId == null ? null : String(token.roleId);
  }
}

function localSessionConnId(token) {
  try {
    const parsed = decodeLocalTokenPayload(token?.token);
    const connId = Number(parsed.connId);
    return Number.isFinite(connId) ? connId : 0;
  } catch {
    return 0;
  }
}

function compareScores(left, right) {
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

export function dedupeLocalTokenRecords(tokens = []) {
  const groups = new Map();
  for (const token of tokens) {
    const roleId = canonicalRoleId(token);
    if (!roleId) continue;
    const parsedRoleId = (() => {
      try {
        return String(decodeLocalTokenPayload(token.token).roleId ?? "");
      } catch {
        return "";
      }
    })();
    const score = [
      String(token.roleId ?? "") === roleId ? 8 : 0,
      parsedRoleId === roleId ? 4 : 0,
      token.importMethod ? 1 : 0,
      localSessionConnId(token),
    ];
    const current = groups.get(roleId);
    if (!current || compareScores(score, current.score) > 0) {
      groups.set(roleId, { token, roleId, score });
    }
  }

  const keepers = new Map(
    [...groups.values()].map(({ token, roleId }) => [token.id, roleId]),
  );
  const duplicates = [];
  const unique = [];
  for (const token of tokens) {
    const roleId = canonicalRoleId(token);
    if (!roleId || keepers.get(token.id) === roleId) {
      unique.push(token);
      continue;
    }
    duplicates.push({
      id: token.id,
      name: token.name,
      roleId,
      keeperId: [...keepers.entries()].find(([, id]) => id === roleId)?.[0],
    });
  }
  return { tokens: unique, duplicates };
}

export function decodeLocalTokenPayload(raw) {
  const value = String(raw || "").trim();
  if (!value) throw new Error("Token 不能为空");
  const direct = tryJson(value);
  if (direct?.roleToken) return normalizePayload(direct);

  const unwrapped = value.replace(/^["']|["']$/g, "");
  for (const candidate of [
    unwrapped,
    unwrapped.replace(/-/g, "+").replace(/_/g, "/"),
    unwrapped.split("").reverse().join(""),
  ]) {
    const padded = candidate.padEnd(
      candidate.length + ((4 - (candidate.length % 4)) % 4),
      "=",
    );
    try {
      const decoded = JSON.parse(atob(padded));
      if (decoded?.roleToken) return normalizePayload(decoded);
    } catch {
      // Try the next supported local token encoding.
    }
  }
  throw new Error("无法解析本地 Token");
}

export function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

function readLocalSettings(tokenId) {
  try {
    const parsed = JSON.parse(
      localStorage.getItem(`daily-settings:${tokenId}`) || "null",
    );
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : null;
  } catch {
    return null;
  }
}

async function readNasRefreshCredentialSummary(request, serverTokens) {
  try {
    const status = await request("/api/token-refresh/status");
    const statusTokens = Array.isArray(status?.tokens) ? status.tokens : [];
    const configured = statusTokens.filter(
      (token) => token?.refresh_credential_configured,
    ).length;
    return {
      total: statusTokens.length || serverTokens.length,
      configured,
      missing: Math.max(
        0,
        (statusTokens.length || serverTokens.length) - configured,
      ),
      configuredIds: statusTokens
        .filter((token) => token?.refresh_credential_configured)
        .map((token) => String(token.token_id ?? token.id ?? "")),
      error: null,
    };
  } catch (error) {
    return {
      total: serverTokens.length,
      configured: null,
      missing: null,
      configuredIds: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Build a user-facing result that distinguishes local upload capability from
 * the authoritative server refresh-credential state.
 */
export function buildTokenSyncNotice(result = {}) {
  const created = Number(result.created) || 0;
  const updated = Number(result.updated) || 0;
  const duplicates = Number(result.localDuplicatesIgnored) || 0;
  const accountFailures = Number(result.failed) || 0;
  const localMissing = Number(result.refreshCredentialsMissing) || 0;
  const uploadFailures = Number(result.refreshCredentialsFailed) || 0;
  const nasConfigured = result.refreshCredentialsConfiguredNas;
  const nasMissing = result.refreshCredentialsMissingNas;
  const nasTotal = result.refreshCredentialsTotalNas;
  const nasStatusError = result.refreshCredentialsStatusError;
  const summary = `账号同步完成：新增 ${created}，更新 ${updated}，发现本地重复 ${duplicates}`;
  const localDetails = [];
  if (localMissing > 0) {
    localDetails.push(`本机缺少 ${localMissing} 个 BIN，已跳过上传`);
  }
  if (uploadFailures > 0) {
    localDetails.push(`BIN 上传失败 ${uploadFailures} 个`);
  }
  const localText =
    localDetails.length > 0 ? `；${localDetails.join("；")}` : "";

  if (accountFailures > 0) {
    return {
      type: "warning",
      message: `${summary}，Token 同步失败 ${accountFailures} 个${localText}`,
    };
  }
  if (nasStatusError || nasMissing === null || nasMissing === undefined) {
    return {
      type: "warning",
      message: `${summary}；无法确认服务器自动刷新凭据状态${
        nasStatusError ? `（${nasStatusError}）` : ""
      }${localText}`,
    };
  }
  if (Number(nasMissing) > 0) {
    return {
      type: "warning",
      message: `${summary}；服务器自动刷新凭据 ${Number(nasConfigured) || 0}/${
        Number(nasTotal) || 0
      }，仍缺少 ${Number(nasMissing)} 个，自动刷新不可用${localText}`,
    };
  }
  return {
    type: localMissing > 0 || uploadFailures > 0 ? "info" : "success",
    message: `${summary}；服务器自动刷新凭据 ${Number(nasConfigured) || 0}/${
      Number(nasTotal) || 0
    } 已配置${localText}`,
  };
}

/**
 * Upsert browser-local tokens and their per-account settings into the server store.
 * Existing server accounts are matched by roleId so task selections stay intact.
 * @param {object} options Sync inputs and API transport.
 * @param {Array} options.tokens Browser token records.
 * @param {Function} options.request Authenticated server request function.
 * @param {Function} [options.getRefreshCredential] Reads the account's BIN bytes.
 * @returns {Promise<object>} Sync counts, ID map and resulting accounts.
 */
export async function syncLocalTokensToServer({
  tokens = [],
  request,
  getRefreshCredential = null,
}) {
  const localDedupe = dedupeLocalTokenRecords(tokens);
  tokens = localDedupe.tokens;
  const current = await request("/api/tokens");
  const serverTokens = Array.isArray(current) ? current : [];
  const byRoleId = new Map(
    serverTokens
      .map((token) => [
        expectedRoleIdFromToken(token) ||
          (token.roleId != null ? String(token.roleId) : null),
        token,
      ])
      .filter(([roleId]) => roleId != null),
  );
  let created = 0;
  let updated = 0;
  let failed = 0;
  let refreshCredentialsConfigured = 0;
  let refreshCredentialsMissing = 0;
  let refreshCredentialsFailed = 0;
  const syncedLocalIds = new Set();
  const credentialReadyLocalIds = new Set();
  const tokenIdMap = {};

  for (const token of tokens) {
    try {
      const parsed = decodeLocalTokenPayload(token.token);
      const roleId = token.roleId ?? parsed.roleId ?? null;
      const expectedRoleId =
        expectedRoleIdFromToken(token) ||
        (roleId != null ? String(roleId) : null);
      const existing =
        (expectedRoleId ? byRoleId.get(expectedRoleId) : null) ||
        serverTokens.find((item) => item.id === token.serverAccountId) ||
        serverTokens.find((item) => item.id === token.id);
      const body = {
        name: token.name,
        token: createBrowserTokenValue(parsed),
        roleId,
        expected_role_id: expectedRoleId,
        sessId: parsed.sessId,
        connId: parsed.connId,
        isRestore: parsed.isRestore,
        ws_url: token.wsUrl || null,
        server: token.server || null,
        importMethod: token.importMethod || existing?.importMethod || null,
        daily_settings: readLocalSettings(token.id),
        enabled: existing ? Boolean(existing.enabled) : token.enabled !== false,
      };
      let serverTokenId = existing?.id || null;

      if (existing) {
        const [updatedToken] = await request(
          `/api/tokens/${encodeURIComponent(existing.id)}`,
          {
            method: "PATCH",
            body,
          },
        );
        const index = serverTokens.findIndex((item) => item.id === existing.id);
        if (index >= 0 && updatedToken) serverTokens[index] = updatedToken;
        tokenIdMap[token.id] = existing.id;
        serverTokenId = existing.id;
        syncedLocalIds.add(token.id);
        updated += 1;
      } else {
        const [createdToken] = await request("/api/tokens", {
          method: "POST",
          body: { ...body, id: token.id },
        });
        serverTokens.push(createdToken);
        tokenIdMap[token.id] = createdToken.id;
        serverTokenId = createdToken.id;
        syncedLocalIds.add(token.id);
        if (expectedRoleId) {
          byRoleId.set(expectedRoleId, createdToken);
        }
        created += 1;
      }

      if (getRefreshCredential && serverTokenId) {
        try {
          const credential = await getRefreshCredential(token);
          if (!credential) {
            refreshCredentialsMissing += 1;
          } else {
            await request(
              `/api/tokens/${encodeURIComponent(serverTokenId)}/refresh-credential`,
              {
                method: "PUT",
                body: { bin_base64: arrayBufferToBase64(credential) },
              },
            );
            refreshCredentialsConfigured += 1;
            credentialReadyLocalIds.add(token.id);
          }
        } catch {
          refreshCredentialsFailed += 1;
        }
      }
    } catch {
      failed += 1;
    }
  }

  const nasCredentials = await readNasRefreshCredentialSummary(
    request,
    serverTokens,
  );
  const nasCredentialIds = new Set(nasCredentials.configuredIds || []);
  const localDuplicates = localDedupe.duplicates.map((duplicate) => {
    const keeperServerId = tokenIdMap[duplicate.keeperId] || null;
    const keeperCredentialReady =
      credentialReadyLocalIds.has(duplicate.keeperId) ||
      (keeperServerId != null &&
        nasCredentialIds.has(String(keeperServerId)));
    return {
      ...duplicate,
      keeperServerId,
      keeperCredentialReady,
      removable:
        syncedLocalIds.has(duplicate.keeperId) && keeperCredentialReady,
    };
  });
  return {
    created,
    updated,
    failed,
    refreshCredentialsConfigured,
    refreshCredentialsMissing,
    refreshCredentialsFailed,
    refreshCredentialsConfiguredNas: nasCredentials.configured,
    refreshCredentialsMissingNas: nasCredentials.missing,
    refreshCredentialsTotalNas: nasCredentials.total,
    refreshCredentialsStatusError: nasCredentials.error,
    localDuplicates,
    localDuplicatesIgnored: localDuplicates.length,
    tokenIdMap,
    accounts: serverTokens,
  };
}
