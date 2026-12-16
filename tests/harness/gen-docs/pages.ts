// What each docs page is, read from the built bot (pages-preload.cjs), for tests
// that go through every page: the website's help panels (tests/scenarios/help-site.test.ts)
// and the help drift check (tests/gen-docs/help-drift.test.ts).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { botFlags } from "../../../sim/node-flags";

const ROOT = path.join(__dirname, "..", "..", "..");

type DocsPageInfo = {
	path: string;
	/** not on the website */
	hidden: boolean;
	/** an error page (what argument errors link to) */
	error: boolean;
	/** the command whose page it is */
	command?: string;
	/** it has a website-only rest */
	more: boolean;
	/** the settings area it's about */
	panel?: string;
};

export type DocsDump = {
	pages: DocsPageInfo[];
	/** what's out of step between help and the code (src/docs/drift.ts) */
	drift: string[];
};

/** Starts the built bot without connecting it and reads its docs registry. */
export function dumpDocs(): DocsDump {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-docs-"));
	try {
		fs.writeFileSync(
			path.join(dir, "config.json"),
			JSON.stringify({
				owners: [],
				syncSlashCommands: true,
				listings: {},
				testing: { users: [] },
			}),
		);
		const out = path.join(dir, "docs.json");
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
					"pages-preload.cjs",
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
					DOCS_OUT: out,
				},
				encoding: "utf-8",
				timeout: 60_000,
			},
		);
		if (res.status !== 0)
			throw new Error("dump-docs failed:\n" + res.stdout + res.stderr);
		return JSON.parse(fs.readFileSync(out, "utf-8")) as DocsDump;
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}
