import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { loadModule } from "./helpers/loadModule.js";

test("backend connection logs omit credential queries and early close clears the timeout", async () => {
  const timers = new Map();
  let timerId = 0;
  class Socket {
    constructor() {
      this.handlers = {};
    }
    on(event, handler) {
      this.handlers[event] = handler;
    }
    close() {}
  }
  const { GameClient } = await loadModule(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    {
      "./bonProtocol.js": {},
      ws: { default: Socket },
    },
    {
      setTimeout(callback) {
        const id = ++timerId;
        timers.set(id, callback);
        return id;
      },
      clearTimeout(id) {
        timers.delete(id);
      },
    },
  );
  const client = new GameClient({ roleToken: "secret-test-token", roleId: 1 });
  const logs = [];
  client.log = (...args) => logs.push(args);
  const connection = client.connect();
  const rejected = assert.rejects(connection, /连接在建立前已关闭/);
  client.ws.handlers.close(1006, "closed");
  await rejected;
  assert.equal(timers.size, 0);
  assert.equal(JSON.stringify(logs).includes("secret-test-token"), false);
  assert.equal(logs[0][1], "wss://xxz-xyzw.hortorgames.com/agent");
});

test("pending command errors retain the close code and command name", async () => {
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    handlers = {};
    on(event, handler) {
      this.handlers[event] = handler;
    }
    send() {}
  }
  const { GameClient } = await loadModule(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    {
      "./bonProtocol.js": {
        bon: { encode: (value) => value },
        encode: (value) => value,
        getEnc: () => "x",
      },
      ws: { default: Socket },
    },
  );
  const client = new GameClient({ roleToken: "secret-test-token", roleId: 1 });
  client.connected = true;
  client.ws = new Socket();

  const pending = client._sendWithPromise("matchteam_create", {}, 10_000);
  client._rejectPendingRequests({ closeCode: 1006, closeReason: "" });

  await assert.rejects(pending, (error) => {
    assert.equal(error.message, "连接已关闭");
    assert.equal(error.closeCode, 1006);
    assert.equal(error.command, "matchteam_create");
    assert.equal(error.connectionClosed, true);
    return true;
  });
});

test("battle commands fetch the current battle version and inject it once", async () => {
  const { GameClient } = await loadModule(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    {
      "./bonProtocol.js": {},
      ws: { default: class Socket {} },
    },
  );
  const client = new GameClient({ roleToken: "secret-test-token", roleId: 1 });
  const calls = [];
  client._sendWithPromise = async (cmd, params = {}) => {
    calls.push({ cmd, params });
    if (cmd === "fight_startlevel") {
      return { battleData: { version: 240999 } };
    }
    return { ok: true };
  };

  await client.sendWithPromise("arena_startarea");
  await client.sendWithPromise("fight_startareaarena", { targetId: 9001 });
  await client.sendWithPromise("fight_startareaarena", { targetId: 9002 });

  assert.deepEqual(
    calls.map(({ cmd }) => cmd),
    [
      "arena_startarea",
      "fight_startlevel",
      "fight_startareaarena",
      "fight_startareaarena",
    ],
  );
  assert.equal(calls[2].params.battleVersion, 240999);
  assert.equal(calls[2].params.targetId, 9001);
  assert.equal(calls[3].params.battleVersion, 240999);
  assert.equal(calls[3].params.targetId, 9002);
});

test("card claims include the browser-compatible default card id", async () => {
  const sent = [];
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    send(raw) {
      sent.push(raw);
    }
  }
  const { GameClient } = await loadModule(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    {
      "./bonProtocol.js": {
        bon: { encode: (value) => value },
        encode: (value) => value,
        getEnc: () => "x",
      },
      ws: { default: Socket },
    },
  );
  const client = new GameClient({ roleToken: "secret-test-token", roleId: 1 });
  client.connected = true;
  client.ws = new Socket();
  const release = (seq) => {
    const pending = client.promises[seq];
    clearTimeout(pending.timer);
    delete client.promises[seq];
    pending.resolve({ ok: true });
  };

  const defaultClaim = client.sendWithPromise("card_claimreward", {}, 1000);
  assert.equal(JSON.stringify(sent[0].body), JSON.stringify({ cardId: 1 }));
  release(1);
  await defaultClaim;

  const permanentCardClaim = client.sendWithPromise(
    "card_claimreward",
    { cardId: 4003 },
    1000,
  );
  assert.equal(JSON.stringify(sent[1].body), JSON.stringify({ cardId: 4003 }));
  release(2);
  await permanentCardClaim;
});

test("fight_level uses the browser-compatible raw body while heartbeat uses an empty object", async () => {
  const sent = [];
  class Socket {
    static OPEN = 1;
    readyState = Socket.OPEN;
    send(raw) {
      sent.push(raw);
    }
  }
  const { GameClient } = await loadModule(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    {
      "./bonProtocol.js": {
        bon: {
          encode: (value) => ({ encoded: value }),
        },
        encode: (value) => value,
        getEnc: () => "x",
      },
      ws: { default: Socket },
    },
  );
  const client = new GameClient({ roleToken: "secret-test-token", roleId: 1 });
  client.connected = true;
  client.ws = new Socket();
  client.battleVersion = 240525;

  const settlement = client._sendWithPromise(
    "fight_level",
    { battleVersion: 240525 },
    1000,
  );
  assert.equal(
    JSON.stringify(sent[0].body),
    JSON.stringify({ battleVersion: 240525 }),
  );
  const pending = client.promises[1];
  clearTimeout(pending.timer);
  delete client.promises[1];
  pending.resolve({ ok: true });
  await settlement;

  client._sendHeartbeat();
  assert.equal(JSON.stringify(sent[1].body), "{}");
});

test("NAS push protocol registers calculation, settlement, upgrade and item responses", async () => {
  const source = await readFile(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /fight_calcleveltime: \{\}/);
  assert.match(source, /fight_level: \{\}/);
  assert.match(source, /system_hangupupgrade: \{ upgradeNum: 1 \}/);
  assert.match(source, /item_consume: \{ itemId: 1008, quantity: 1 \}/);
  assert.match(source, /fight_calcleveltimeresp: "fight_calcleveltime"/);
  assert.match(source, /fight_levelresp: "fight_level"/);
  assert.match(source, /system_hangupupgraderesp: "system_hangupupgrade"/);
  assert.match(source, /item_consumeresp: "item_consume"/);
});

test("NAS star challenge protocol registers info, battle, claim and draw responses", async () => {
  const source = await readFile(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /nmext_getinfo: \{\}/);
  assert.match(source, /nmext_startboss: \{/);
  assert.match(source, /nmext_claimstarreward: \{\}/);
  assert.match(source, /nmext_drawturntable: \{ itemId: 36997 \}/);
  assert.match(source, /presetteam_typegetinfo: \{ types: \[101, 102/);
  assert.match(source, /nmext_getinforesp: "nmext_getinfo"/);
  assert.match(source, /nmext_startbossresp: "nmext_startboss"/);
  assert.match(source, /nmext_claimstarrewardresp: "nmext_claimstarreward"/);
  assert.match(source, /nmext_drawturntableresp: "nmext_drawturntable"/);
  assert.match(source, /presetteam_typegetinforesp: "presetteam_typegetinfo"/);
});

test("NAS Apex guess protocol registers role, match and guess responses", async () => {
  const source = await readFile(
    new URL("../render-backend/lib/gameClient.js", import.meta.url),
    "utf8",
  );
  assert.match(source, /apex_getroleinfo: \{\}/);
  assert.match(source, /apex_getguesslist: \{ scheduleId: 0, idx: 0 \}/);
  assert.match(source, /apex_guess: \{ teamId: "" \}/);
  assert.match(source, /apex_getroleinforesp: "apex_getroleinfo"/);
  assert.match(source, /apex_getguesslistresp: "apex_getguesslist"/);
  assert.match(source, /apex_guessresp: "apex_guess"/);
});
