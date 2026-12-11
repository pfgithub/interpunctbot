// Pins what the bot registers at startup and in which order: old-router commands, docs
// pages, interaction/modal handlers, slash forms, and the slash command payloads in the
// order they are synced. Commands register as an import side effect, so moving code
// between files can change this order; the snapshot catches it.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.join(__dirname, "..", "..");

describe("registration order", () => {
	it("registers commands, docs and slash payloads in a fixed order", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-reg-"));
		fs.writeFileSync(
			path.join(dir, "config.json"),
			JSON.stringify({
				owners: [],
				slashCommandServer: "0",
				listings: {},
				testing: { users: [] },
			}),
		);
		const outFile = path.join(dir, "registration.json");
		const res = spawnSync(
			process.execPath,
			[
				"--disable-proto=delete",
				"-r",
				path.join(ROOT, "tests", "harness", "no-network.cjs"),
				"-r",
				path.join(ROOT, "tests", "harness", "dump-registration.cjs"),
				path.join(ROOT, "built", "index.js"),
				"--gen-docs",
				path.join(dir, "website"),
			],
			{
				cwd: ROOT,
				env: {
					...process.env,
					NODE_ENV: "test",
					INTERPUNCT_CONFIG_DIR: dir,
					REGISTRATION_OUT: outFile,
				},
				encoding: "utf-8",
				timeout: 60_000,
			},
		);
		expect(res.status, res.stdout + res.stderr).toBe(0);
		const reg = JSON.parse(fs.readFileSync(outFile, "utf-8"));
		fs.rmSync(dir, { recursive: true, force: true });
		expect(reg.commands.length).toBeGreaterThan(100);
		expect(reg.slash.length).toBeGreaterThan(10);
		expect(reg).toMatchSnapshot();
	});
});
