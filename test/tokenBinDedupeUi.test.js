import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const [singleBin, multiBin, tokenStore] = await Promise.all([
  readFile(
    new URL("../src/views/TokenImport/SingleBinTokenForm.vue", import.meta.url),
    "utf8",
  ),
  readFile(
    new URL("../src/views/TokenImport/BinTokenForm.vue", import.meta.url),
    "utf8",
  ),
  readFile(new URL("../src/stores/tokenStore.ts", import.meta.url), "utf8"),
]);

test("BIN imports merge by stable role instead of adding hash duplicates", () => {
  for (const source of [singleBin, multiBin]) {
    assert.match(source, /findTokenByExpectedRole/);
    assert.match(source, /expectedRoleIdFromToken/);
    assert.match(source, /await tokenStore\.removeToken\(duplicate\.id\)/);
  }
  assert.match(singleBin, /roleId: binRes\[3\]/);
  assert.match(singleBin, /importForm\.name = `\$\{binRes\[4\]\}-\$\{binRes\[2\]\}-\$\{binRes\[3\]\}`/);
  assert.match(tokenStore, /expectedRoleId: tokenData\.expectedRoleId \?\? null/);
});
