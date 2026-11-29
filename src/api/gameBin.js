import { loadServerConnection } from "@/api/serverTasks";

const NAS_TOKEN_ID_MAP_KEY = "xyzw_nas_token_id_map";

export function resolveNasTokenId(token, storage = globalThis.localStorage) {
  const serverAccountId = String(token?.serverAccountId || "").trim();
  if (serverAccountId) return serverAccountId;

  const localTokenId = String(token?.id || "").trim();
  if (!localTokenId || typeof storage?.getItem !== "function") {
    return localTokenId;
  }

  try {
    const tokenIdMap = JSON.parse(
      storage.getItem(NAS_TOKEN_ID_MAP_KEY) || "{}",
    );
    const mappedId = String(tokenIdMap?.[localTokenId] || "").trim();
    if (mappedId) return mappedId;
  } catch {
    // Fall back to the local ID when the persisted reconciliation map is invalid.
  }

  return localTokenId;
}

async function readResponseError(response) {
  try {
    const text = await response.text();
    if (!text) return "";
    try {
      const body = JSON.parse(text);
      return body?.error || body?.message || text;
    } catch {
      return text;
    }
  } catch {
    return "";
  }
}

/**
 * Fetch one account BIN through the authenticated NAS web session.
 * The response stays in memory and is never persisted by this transport.
 */
export async function fetchGameBinFromNas(
  token,
  {
    fetchImpl = globalThis.fetch,
    storage = globalThis.localStorage,
    connection = loadServerConnection(),
  } = {},
) {
  const tokenId = resolveNasTokenId(token, storage);
  if (!tokenId) throw new Error("账号 ID 无效，无法从 NAS 读取 BIN");
  if (typeof fetchImpl !== "function") {
    throw new TypeError("当前环境不支持从 NAS 读取 BIN");
  }

  const baseUrl = String(connection?.baseUrl || "")
    .trim()
    .replace(/\/+$/, "");
  const apiKey = String(connection?.apiKey || "").trim();
  const headers = { Accept: "application/octet-stream" };
  if (apiKey) headers["x-api-key"] = apiKey;

  const response = await fetchImpl(
    `${baseUrl}/api/tokens/${encodeURIComponent(tokenId)}/game-bin`,
    {
      method: "POST",
      headers,
      cache: "no-store",
      credentials: "same-origin",
    },
  );

  if (!response.ok) {
    const detail = await readResponseError(response);
    if (response.status === 404) {
      throw new Error(detail || "NAS 未保存该账号的 BIN");
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("NAS 登录状态无效或无权读取该账号 BIN");
    }
    throw new Error(
      `NAS 返回 HTTP ${response.status}${detail ? `：${detail}` : ""}`,
    );
  }

  const data = await response.arrayBuffer();
  if (!data?.byteLength) throw new Error("NAS 返回的 BIN 为空");
  return data;
}
