import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
const readableExtensions = new Set([".js", ".ts", ".vue"]);

async function collectFiles(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(path)));
    } else if (readableExtensions.has(extname(entry.name))) {
      files.push(path);
    }
  }
  return files;
}

test("frontend source has no user-visible NAS branding", async () => {
  const offenders = [];
  for (const file of await collectFiles(fileURLToPath(new URL("src", root)))) {
    const source = await readFile(file, "utf8");
    if (/\bNAS\b/.test(source)) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

test("server branding keeps internal NAS compatibility identifiers", async () => {
  const gameBin = await readFile(new URL("src/api/gameBin.js", root), "utf8");
  const pushingLevels = await readFile(
    new URL("src/views/PushingLevels.vue", root),
    "utf8",
  );
  assert.match(gameBin, /NAS_TOKEN_ID_MAP_KEY/);
  assert.match(gameBin, /xyzw_nas_token_id_map/);
  assert.match(pushingLevels, /<n-radio value="nas">服务器推图<\/n-radio>/);
  assert.match(pushingLevels, /push-execution-mode[^;]*"nas"/);
});

test("backend user-facing logs and errors use server branding", async () => {
  for (const path of [
    "render-backend/server.js",
    "render-backend/lib/pushRunner.js",
    "render-backend/lib/pushSessionManager.js",
    "render-backend/lib/taskLogDescriptions.js",
  ]) {
    const source = await readFile(new URL(path, root), "utf8");
    assert.doesNotMatch(source, /\bNAS\b/, path);
  }
});
