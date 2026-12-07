// Runs the core tests in three time zones. Works on Windows, macOS and Linux,
// because the zone is set on the child process instead of with a shell prefix.
"use strict";
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const file = path.join(__dirname, "core.test.cjs");
const zones = ["UTC", "America/Los_Angeles", "Pacific/Auckland"];
let failed = false;
for (const tz of zones) {
  console.log("\n== Time zone: " + tz + " ==");
  const r = spawnSync(process.execPath, ["--test", file], { stdio: "inherit", env: Object.assign({}, process.env, { TZ: tz }) });
  if (r.status !== 0) failed = true;
}
process.exit(failed ? 1 : 0);
