const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const test = require("node:test");

const desktopRoot = path.join(__dirname, "..");

test("desktop setup and diagnostics use server branding", async () => {
  for (const file of ["setup.html", "config.cjs", "nas.cjs", "server.cjs"]) {
    const source = await fs.readFile(path.join(desktopRoot, file), "utf8");
    assert.doesNotMatch(source, /\bNAS\b/, file);
  }

  const setup = await fs.readFile(path.join(desktopRoot, "setup.html"), "utf8");
  assert.match(setup, /连接 XYZW 服务器/);
  assert.match(setup, /服务器地址/);
  assert.match(setup, /服务器 API Key/);
  assert.match(setup, /定时任务在服务器上持续运行/);
});
