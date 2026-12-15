// Runs the knex migrations against the configured database (see src/db/connection.ts), then exits.
// Production runs it before the bot starts (ExecStartPre in the NixOS module):
//   node built/src/migrate.js
// Uses the migrations bundled with the app, so it works from any cwd.

import { db } from "./db/connection";
import { migrateLatest } from "./db/migrations";
import { appPath } from "./paths";
import { logger } from "./observability/log";

const log = logger("migrations");

async function main(): Promise<void> {
	const knex = db();
	try {
		const [batch, done] = await migrateLatest(knex, appPath("migrations"));
		if (done.length) log.info("ran", { batch, migrations: done.join(",") });
		else log.info("database up to date");
	} finally {
		await knex.destroy();
	}
}

main().catch((e: unknown) => {
	log.error("failed", { err: e });
	process.exit(1);
});
