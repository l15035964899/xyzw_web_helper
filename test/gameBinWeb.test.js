import assert from "node:assert/strict";
import test from "node:test";
import { loadModule } from "./helpers/loadModule.js";

const gameBin = await loadModule(
  new URL("../src/api/gameBin.js", import.meta.url),
  {
    "@/api/serverTasks": {
      loadServerConnection: () => ({
        baseUrl: "http://nas.example:3002/",
        apiKey: "test-key",
      }),
    },
  },
);

function memoryStorage(values = {}) {
  const data = new Map(Object.entries(values));
  return {
    getItem(key) {
      return data.get(key) ?? null;
    },
  };
}

test("web server token ids use serverAccountId before the persisted local-id map", () => {
  const storage = memoryStorage({
    xyzw_nas_token_id_map: JSON.stringify({
      "local-map": "server-map",
    }),
  });

  assert.equal(
    gameBin.resolveNasTokenId(
      { id: "local-map", serverAccountId: "server-direct" },
      storage,
    ),
    "server-direct",
  );
  assert.equal(
    gameBin.resolveNasTokenId({ id: "local-map" }, storage),
    "server-map",
  );
  assert.equal(
    gameBin.resolveNasTokenId({ id: "local-only" }, storage),
    "local-only",
  );
});

test("browser fetch reads one account BIN from the server without JSON decoding", async () => {
  const bytes = Uint8Array.from([112, 108, 1, 2, 3]);
  const calls = [];
  const storage = memoryStorage({
    xyzw_nas_token_id_map: JSON.stringify({ local: "server-a" }),
  });
  const result = await gameBin.fetchGameBinFromNas(
    { id: "local", name: "账号 A" },
    {
      storage,
      fetchImpl: async (url, options) => {
        calls.push({ url, options });
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => bytes.buffer,
        };
      },
    },
  );

  assert.deepEqual(new Uint8Array(result), bytes);
  assert.equal(
    calls[0].url,
    "http://nas.example:3002/api/tokens/server-a/game-bin",
  );
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.cache, "no-store");
  assert.equal(calls[0].options.credentials, "same-origin");
  assert.equal(calls[0].options.headers["x-api-key"], "test-key");
  assert.equal(calls[0].options.headers.Accept, "application/octet-stream");
});

test("browser fetch reports a missing server BIN without exposing a response body", async () => {
  await assert.rejects(
    gameBin.fetchGameBinFromNas(
      { id: "account-a" },
      {
        storage: memoryStorage(),
        fetchImpl: async () => ({
          ok: false,
          status: 404,
          text: async () =>
            JSON.stringify({ error: "服务器未保存该账号的 BIN" }),
        }),
      },
    ),
    /服务器未保存该账号的 BIN/,
  );
});
