// The temporary config dir startBot gives the bot: its settings and knexfile, and the entry
// point it runs.

import fs from "node:fs";
import path from "node:path";
import type { BotOptions } from "../start-bot.ts";
import { dropTestDb, type TestDb } from "../test-db.ts";
import { keepBuiltCoverage } from "./coverage.ts";

/** The config dir's files: the bot's settings (config.json, or settings.json and credentials/) and knexfile.json. */
export function writeConfig(
	configDir: string,
	db: TestDb,
	opts: BotOptions,
): void {
	// the bot gets no token: only the edge (started below) has it
	fs.writeFileSync(
		path.join(configDir, "config.json"),
		JSON.stringify({
			owners: opts.owners ?? [],
			// non-production builds only sync slash commands when this is set
			syncSlashCommands: true,
			// the same for a build from before syncSlashCommands (a demo's older ref)
			slashCommandServer: "0",
			listings: {},
			testing: { users: opts.testingUsers ?? [] },
			...opts.config,
		}),
	);
	if (opts.credentials) {
		fs.mkdirSync(path.join(configDir, "credentials"));
		fs.writeFileSync(
			path.join(configDir, "settings.json"),
			JSON.stringify({
				owners: opts.owners ?? [],
				syncSlashCommands: true,
				slashCommandServer: "0",
			}),
		);
		fs.rmSync(path.join(configDir, "config.json"));
	}
	fs.writeFileSync(
		path.join(configDir, "knexfile.json"),
		JSON.stringify({
			test: db.config,
		}),
	);
}

/** The config dir (after keeping its coverage) and, on Postgres, the bot's database. */
export async function removeConfigDir(
	configDir: string,
	db: TestDb,
): Promise<void> {
	keepBuiltCoverage(
		path.join(configDir, "coverage"),
		path.basename(configDir),
	);
	fs.rmSync(configDir, { recursive: true, force: true });
	await dropTestDb(db);
}

/** The bot's entry point in `root`'s build. */
export function botEntry(root: string): string {
	// a demo ref older than src/bot/main.ts has its entry at built/index.js
	const entry = [
		path.join(root, "built", "src", "bot", "main.js"),
		path.join(root, "built", "index.js"),
	].find((f) => fs.existsSync(f));
	if (!entry)
		throw new Error(
			"built/src/bot/main.js missing: globalSetup should have run tsc",
		);
	return entry;
}
