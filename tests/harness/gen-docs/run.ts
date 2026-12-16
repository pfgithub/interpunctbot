// Runs the built bot (`main.js --gen-docs`, so it never connects) with one of this
// directory's preloads, which writes what it finds as JSON (preload-lib.cjs writeDump), and
// returns that: what each docs page is (pages.ts), how each renders (docs-output) and what
// the bot registers (registration-order).

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { botFlags } from "../../../sim/node-flags";

const ROOT = path.join(__dirname, "..", "..", "..");

/**
 * The dump `preload` (`<preload>-preload.cjs`) wrote and, given `readSite`, what it read of
 * the website the bot generated (before the temporary directory goes). Throws with the bot's
 * output if it exits with an error.
 */
export function genDocs<S = undefined>(
	preload: "pages" | "renders" | "registration",
	readSite?: (dir: string) => S,
): { dump: unknown; site: S | undefined } {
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
		const out = path.join(dir, "dump.json");
		const site = path.join(dir, "website");
		const res = spawnSync(
			process.execPath,
			[
				...botFlags(false),
				"-r",
				path.join(ROOT, "sim", "start-bot", "no-network.cjs"),
				"-r",
				path.join(__dirname, `${preload}-preload.cjs`),
				path.join(ROOT, "built", "src", "bot", "main.js"),
				"--gen-docs",
				site,
			],
			{
				cwd: ROOT,
				env: {
					...process.env,
					NODE_ENV: "test",
					INTERPUNCT_CONFIG_DIR: dir,
					DUMP_OUT: out,
				},
				encoding: "utf-8",
				timeout: 60_000,
			},
		);
		if (res.status !== 0)
			throw new Error(
				`gen-docs with ${preload}-preload.cjs exited with ${res.status}:\n` +
					res.stdout +
					res.stderr,
			);
		return {
			dump: JSON.parse(fs.readFileSync(out, "utf-8")),
			site: readSite?.(site),
		};
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}
