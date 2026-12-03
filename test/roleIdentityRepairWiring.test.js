import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const serverSource = await readFile(
  new URL("../render-backend/server.js", import.meta.url),
  "utf8",
);

test("task execution automatically repairs a mismatched role before continuing", () => {
  assert.match(serverSource, /检测到角色身份异常，正在使用服务器 BIN 自动修复/);
  assert.match(
    serverSource,
    /await repairTokenIdentityFromCredential\(token\)/,
  );
  assert.match(
    serverSource,
    /return await runTokenAttempt\(repairedToken,\s*\{\s*allowAutomaticRepair:\s*false,\s*\}\)/,
  );
  assert.match(serverSource, /自动修复失败/);
});

test("initial task connection failures retry once after stored-BIN repair", () => {
  assert.match(serverSource, /首次连接失败：\$\{connectError\.message\}/);
  assert.match(serverSource, /正在使用服务器 BIN 重新登录并重连/);
  assert.match(serverSource, /服务器 BIN 重新登录成功，已原地更新 Token 并重试任务/);
  assert.match(
    serverSource,
    /return await runTokenAttempt\(repairedToken,\s*\{\s*allowAutomaticRepair:\s*false,\s*\}\)/,
  );
  assert.match(serverSource, /首次连接失败，已使用服务器 BIN 重新登录并重连/);
});
