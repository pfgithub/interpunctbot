// Pins what the bot registers at startup. Exact, in order: the slash command payloads in
// the order they are synced, the slash forms of text commands, and the interaction/modal
// handler prefixes. Compared sorted, as sets: the old router's commands, docs pages and
// command help, and the startup warnings about sub-commands without docs; nothing reads
// those registries in insertion order (text lookup and the website sort them, help and
// SlashCommandManager look them up by key). Commands register as an import side effect,
// so moving code between files can change any of this; the snapshot catches it.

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
		for (const key of ["commands", "docs", "commandHelp"]) reg[key].sort();
		reg.subcommandWarnings = res.stdout
			.split("\n")
			.filter((l) => l.includes("Sub-command does not have a command"))
			.sort();
		fs.rmSync(dir, { recursive: true, force: true });
		// only that registration ran: the old router shrinks as features move to the framework
		expect(reg.commands.length).toBeGreaterThan(50);
		expect(reg.slash.length).toBeGreaterThan(10);
		expect(reg).toMatchSnapshot();
	});
});
