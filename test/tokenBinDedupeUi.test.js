import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [singleBin, multiBin, binImport, tokenStore] = await Promise.all([
  readFile(
    new URL("../src/views/TokenImport/SingleBinTokenForm.vue", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../src/views/TokenImport/BinTokenForm.vue", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../src/utils/binTokenImport.js", import.meta.url), "utf8"),
  readFile(new URL("../src/stores/tokenStore.ts", import.meta.url), "utf8"),
]);

test("BIN imports merge by stable role instead of adding hash duplicates", () => {
  for (const source of [binImport, multiBin]) {
    assert.match(source, /findTokenByExpectedRole/);
    assert.match(source, /expectedRoleIdFromToken/);
    assert.match(source, /await tokenStore\.removeToken\(duplicate\.id\)/);
  }
  assert.match(singleBin, /prepareBinToken/);
  assert.match(singleBin, /saveBinToken/);
  assert.match(binImport, /const expectedRoleId = meta\?\.\[3\]/);
  assert.match(binImport, /pendingRoleIds/);
  assert.match(
    tokenStore,
    /expectedRoleId: tokenData\.expectedRoleId \?\? null/,
  );
});
