// Pass the built single_instance_probe.exe. Never launch the installed client.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { basename, resolve } from "node:path";
import { promisify } from "node:util";

assert.equal(process.platform, "win32");
const probe = resolve(process.argv[2] ?? "");
assert.equal(basename(probe), "single_instance_probe.exe");
const run = promisify(execFile);

// A cold burst must produce exactly one test window. A later fresh launch
// must be able to take ownership after the previous process exits.
for (const launches of [5, 1]) {
  const results = await Promise.all(
    Array.from({ length: launches }, () =>
      run(probe, [], { windowsHide: true, timeout: 90_000 }),
    ),
  );
  const reports = results.map(({ stdout }) => stdout.trim()).filter(Boolean);
  assert.equal(reports.length, 1, "expected exactly one primary process");
  assert.deepEqual(reports[0].split(/\r?\n/), [
    "PASS visible",
    "PASS minimized",
    "PASS tray",
  ]);
  console.log(
    `PASS ${launches} launch(es), one primary, visible/minimized/tray`,
  );
}
