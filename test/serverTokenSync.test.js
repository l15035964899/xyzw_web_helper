import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import test from "node:test";
import {
  arrayBufferToBase64,
  buildTokenSyncNotice,
  decodeLocalTokenPayload,
  dedupeLocalTokenRecords,
  syncLocalTokensToServer,
} from "../src/utils/serverTokenSync.js";

test("local token decoder accepts direct and base64 JSON", () => {
  const payload = {
    roleToken: "role-token",
    roleId: 101,
    sessId: 202,
    connId: 303,
    isRestore: 0,
  };
  assert.deepEqual(decodeLocalTokenPayload(JSON.stringify(payload)), payload);
  assert.deepEqual(
    decodeLocalTokenPayload(
      Buffer.from(JSON.stringify(payload)).toString("base64"),
    ),
    payload,
  );
});

test("legacy local tokens dedupe by the role ID contained in the account name", () => {
  const oldIssued = 1_800_000_000_000;
  const newIssued = oldIssued + 10_000;
  const result = dedupeLocalTokenRecords([
    {
      id: "legacy",
      name: "安安-0-101336362",
      roleId: 92373121,
      token: JSON.stringify({
        roleToken: "legacy",
        roleId: 92373121,
        connId: oldIssued,
      }),
    },
    {
      id: "current",
      name: "安安-0-101336362",
      roleId: 101336362,
      importMethod: "wxQrcode",
      token: JSON.stringify({
        roleToken: "current",
        roleId: 101336362,
        connId: newIssued,
      }),
    },
    {
      id: "different-role",
      name: "安安-0-101336363",
      roleId: 101336363,
      token: JSON.stringify({
        roleToken: "different",
        roleId: 101336363,
        connId: newIssued,
      }),
    },
  ]);

  assert.deepEqual(
    result.tokens.map((token) => token.id),
    ["current", "different-role"],
  );
  assert.equal(result.duplicates.length, 1);
  assert.equal(result.duplicates[0].id, "legacy");
  assert.equal(result.duplicates[0].keeperId, "current");
  assert.equal(result.duplicates[0].roleId, "101336362");
});

test("sync uploads the local BIN as a private refresh credential", async () => {
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  try {
    const bin = new Uint8Array([1, 2, 3, 4, 5]);
    const calls = [];
    const server = [
      { id: "server-a", roleId: 101, name: "账号一", enabled: true },
    ];
    const request = async (path, options = {}) => {
      calls.push({ path, options });
      if (path === "/api/tokens" && !options.method) return [...server];
      if (path.endsWith("/refresh-credential") && options.method === "PUT") {
        return { ok: true };
      }
      if (path === "/api/token-refresh/status") {
        return {
          tokens: [{ id: "server-a", refresh_credential_configured: true }],
        };
      }
      if (path.startsWith("/api/tokens/") && options.method === "PATCH") {
        return [{ ...server[0], importMethod: "wxQrcode" }];
      }
      throw new Error(`Unexpected request: ${path}`);
    };
    const result = await syncLocalTokensToServer({
      tokens: [
        {
          id: "local-a",
          name: "账号一",
          roleId: 101,
          importMethod: "wxQrcode",
          token: JSON.stringify({
            roleToken: "role-token",
            roleId: 101,
            connId: 1_800_000_000_000,
          }),
        },
      ],
      request,
      getRefreshCredential: async () => bin.buffer,
    });

    assert.equal(result.refreshCredentialsConfigured, 1);
    assert.equal(result.refreshCredentialsMissing, 0);
    assert.equal(result.refreshCredentialsFailed, 0);
    assert.equal(result.refreshCredentialsConfiguredNas, 1);
    assert.equal(result.refreshCredentialsMissingNas, 0);
    assert.equal(arrayBufferToBase64(bin.buffer), "AQIDBAU=");
    const upload = calls.find(({ path }) =>
      path.endsWith("/refresh-credential"),
    );
    assert.equal(upload.options.body.bin_base64, "AQIDBAU=");
    const update = calls.find(({ options }) => options.method === "PATCH");
    assert.equal(update.options.body.importMethod, "wxQrcode");
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("duplicate cleanup does not depend on unrelated local BIN gaps", async () => {
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  try {
    const oldIssued = 1_800_000_000_000;
    const server = [
      {
        id: "server-a",
        expected_role_id: "105554675",
        name: "安～-0-105554675",
        enabled: true,
      },
    ];
    const request = async (path, options = {}) => {
      if (path === "/api/tokens" && !options.method) return [...server];
      if (path === "/api/token-refresh/status") {
        return {
          tokens: [
            {
              token_id: "server-a",
              refresh_credential_configured: true,
            },
          ],
        };
      }
      if (path.startsWith("/api/tokens/") && options.method === "PATCH") {
        return [{ ...server[0], ...options.body }];
      }
      throw new Error(`Unexpected request: ${path}`);
    };
    const result = await syncLocalTokensToServer({
      tokens: [
        {
          id: "old",
          name: "安～-0-105554675",
          roleId: 75175818,
          token: JSON.stringify({
            roleToken: "old",
            roleId: 75175818,
            connId: oldIssued,
          }),
        },
        {
          id: "new",
          name: "安～-0-105554675",
          roleId: 75175818,
          token: JSON.stringify({
            roleToken: "new",
            roleId: 75175818,
            connId: oldIssued + 10_000,
          }),
        },
      ],
      request,
      getRefreshCredential: async () => null,
    });

    assert.equal(result.refreshCredentialsMissing, 1);
    assert.equal(result.localDuplicates.length, 1);
    assert.equal(result.localDuplicates[0].id, "old");
    assert.equal(result.localDuplicates[0].keeperId, "new");
    assert.equal(result.localDuplicates[0].keeperServerId, "server-a");
    assert.equal(result.localDuplicates[0].keeperCredentialReady, true);
    assert.equal(result.localDuplicates[0].removable, true);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("sync notice treats local BIN absence as informational when the server is configured", () => {
  const notice = buildTokenSyncNotice({
    created: 0,
    updated: 12,
    localDuplicatesIgnored: 0,
    failed: 0,
    refreshCredentialsMissing: 12,
    refreshCredentialsFailed: 0,
    refreshCredentialsConfiguredNas: 12,
    refreshCredentialsMissingNas: 0,
    refreshCredentialsTotalNas: 12,
  });

  assert.equal(notice.type, "info");
  assert.match(notice.message, /本机缺少 12 个 BIN/);
  assert.match(notice.message, /服务器自动刷新凭据 12\/12 已配置/);
  assert.doesNotMatch(notice.message, /自动刷新不可用/);
});

test("sync notice warns when the server itself lacks refresh credentials", () => {
  const notice = buildTokenSyncNotice({
    created: 0,
    updated: 12,
    failed: 0,
    refreshCredentialsMissing: 12,
    refreshCredentialsConfiguredNas: 0,
    refreshCredentialsMissingNas: 12,
    refreshCredentialsTotalNas: 12,
  });

  assert.equal(notice.type, "warning");
  assert.match(notice.message, /服务器自动刷新凭据 0\/12/);
  assert.match(notice.message, /自动刷新不可用/);
});

test("sync notice does not misreport local BIN gaps as account sync failures", () => {
  const notice = buildTokenSyncNotice({
    created: 0,
    updated: 12,
    failed: 0,
    refreshCredentialsMissing: 12,
    refreshCredentialsConfiguredNas: 12,
    refreshCredentialsMissingNas: 0,
    refreshCredentialsTotalNas: 12,
  });

  assert.equal(notice.type, "info");
  assert.doesNotMatch(notice.message, /Token 同步失败/);
});

test("sync notice warns when server credential status cannot be confirmed", () => {
  const notice = buildTokenSyncNotice({
    created: 0,
    updated: 12,
    failed: 0,
    refreshCredentialsMissing: 0,
    refreshCredentialsStatusError: "status unavailable",
  });

  assert.equal(notice.type, "warning");
  assert.match(notice.message, /无法确认服务器自动刷新凭据状态/);
  assert.match(notice.message, /status unavailable/);
});

test("sync updates existing role and adds a new account with local settings", async () => {
  const previousStorage = globalThis.localStorage;
  const settings = new Map([
    ["local-new", JSON.stringify({ arenaFormation: 4 })],
  ]);
  globalThis.localStorage = {
    getItem(key) {
      return settings.get(key.replace("daily-settings:", "")) || null;
    },
  };
  try {
    const calls = [];
    const server = [
      { id: "server-old", roleId: 101, name: "旧账号", enabled: false },
    ];
    const request = async (path, options = {}) => {
      calls.push({ path, options });
      if (path === "/api/tokens" && !options.method) return [...server];
      if (path === "/api/tokens" && options.method === "POST") {
        const created = { id: options.body.id, roleId: options.body.roleId };
        server.push(created);
        return [created];
      }
      if (path.startsWith("/api/tokens/") && options.method === "PATCH") {
        return [{ id: path.split("/").at(-1), roleId: 101 }];
      }
      throw new Error(`Unexpected request: ${path}`);
    };
    const result = await syncLocalTokensToServer({
      tokens: [
        {
          id: "local-old",
          name: "已有账号",
          roleId: 101,
          token: JSON.stringify({ roleToken: "old", roleId: 999 }),
        },
        {
          id: "local-new",
          name: "新账号",
          roleId: 202,
          token: JSON.stringify({ roleToken: "new", roleId: 888 }),
        },
      ],
      request,
    });
    assert.equal(result.created, 1);
    assert.equal(result.updated, 1);
    assert.equal(result.failed, 0);
    assert.deepEqual(result.tokenIdMap, {
      "local-old": "server-old",
      "local-new": "local-new",
    });
    assert.equal(result.accounts.length, 2);
    assert.ok(calls.some(({ path }) => path === "/api/tokens/server-old"));
    const updateCall = calls.find(
      ({ path, options }) =>
        path === "/api/tokens/server-old" && options.method === "PATCH",
    );
    assert.equal(updateCall.options.body.enabled, false);
    const createCall = calls.find(({ options }) => options.method === "POST");
    assert.equal(createCall.options.body.id, "local-new");
    assert.equal(createCall.options.body.roleId, 202);
    assert.deepEqual(createCall.options.body.daily_settings, {
      arenaFormation: 4,
    });
  } finally {
    globalThis.localStorage = previousStorage;
  }
});

test("sync matches accounts by displayed role id instead of stale auth role id", async () => {
  const previousStorage = globalThis.localStorage;
  globalThis.localStorage = { getItem: () => null };
  try {
    const calls = [];
    const server = [
      {
        id: "server-a",
        name: "AIRUI-0-82539560",
        roleId: 75758961,
        enabled: true,
      },
      {
        id: "server-b",
        name: "AIRUI-1-462554796",
        roleId: 462554796,
        enabled: true,
      },
    ];
    const request = async (path, options = {}) => {
      calls.push({ path, options });
      if (path === "/api/tokens" && !options.method) return [...server];
      if (path.startsWith("/api/tokens/") && options.method === "PATCH") {
        const id = path.split("/").at(-1);
        const current = server.find((token) => token.id === id);
        return [{ ...current, ...options.body }];
      }
      throw new Error(`Unexpected request: ${path}`);
    };

    await syncLocalTokensToServer({
      tokens: [
        {
          id: "local-a",
          name: "AIRUI-0-82539560",
          roleId: 75758961,
          token: JSON.stringify({ roleToken: "role-a", roleId: 75758961 }),
        },
      ],
      request,
    });

    const update = calls.find(({ options }) => options.method === "PATCH");
    assert.equal(update.path, "/api/tokens/server-a");
    assert.equal(update.options.body.expected_role_id, "82539560");
  } finally {
    globalThis.localStorage = previousStorage;
  }
});
