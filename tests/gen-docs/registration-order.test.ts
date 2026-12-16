// Pins what the bot registers at startup. Exact, in order: the slash command payloads in
// the order they are synced, the slash forms of text commands, and the element kinds and
// custom_id prefixes. Compared sorted, as sets: the docs pages and command help; nothing
// reads those registries in insertion order (the website sorts them, help looks them up
// by key). Commands register as an import side effect, so moving code between files can
// change any of this; the snapshot catches it.

import { botFlags } from "../../sim/node-flags";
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
				syncSlashCommands: true,
				listings: {},
				testing: { users: [] },
			}),
		);
		let reg;
		try {
			const outFile = path.join(dir, "registration.json");
			const res = spawnSync(
				process.execPath,
				[
					...botFlags(false),
					"-r",
					path.join(ROOT, "sim", "start-bot", "no-network.cjs"),
					"-r",
					path.join(
						ROOT,
						"tests",
						"harness",
						"gen-docs",
						"registration-preload.cjs",
					),
					path.join(ROOT, "built", "src", "bot", "main.js"),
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
			reg = JSON.parse(fs.readFileSync(outFile, "utf-8"));
			for (const key of ["docs", "commandHelp"]) reg[key].sort();
		} finally {
			fs.rmSync(dir, { recursive: true, force: true });
		}
		// only a check that the dump worked
		expect(reg.docs.length).toBeGreaterThan(10);
		expect(reg.slash.length).toBeGreaterThan(10);
		expect(reg).toMatchSnapshot();
	});
});
