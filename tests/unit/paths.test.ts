// src/paths.ts: where bundled files are read from and state is written.

import fs from "node:fs";
import path from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { appPath, statePath } from "../../src/paths";

afterEach(() => vi.unstubAllEnvs());

test("appPath is under the directory with package.json", () => {
	expect(fs.existsSync(appPath("package.json"))).toBe(true);
});

test("statePath is under INTERPUNCT_STATE_DIR, read when used, or the cwd", () => {
	vi.stubEnv("INTERPUNCT_STATE_DIR", "/var/lib/x");
	expect(statePath(".restarting")).toBe(
		path.join("/var/lib/x", ".restarting"),
	);
	vi.stubEnv("INTERPUNCT_STATE_DIR", "");
	expect(statePath("heartbeat")).toBe(path.join(process.cwd(), "heartbeat"));
});
