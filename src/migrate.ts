// Runs the knex migrations against the configured database (see src/db/connection.ts), then exits.
// Production runs it before the bot starts (ExecStartPre in the NixOS module):
//   node built/src/migrate.js
// Uses the migrations bundled with the app, so it works from any cwd.

import { db } from "./db/connection";
import { migrateLatest } from "./db/migrations";
import { appPath } from "./paths";
import { log } from "./observability/log";

async function main(): Promise<void> {
	const knex = db();
	try {
		const [batch, done] = await migrateLatest(knex, appPath("migrations"));
		log.info(
			done.length
				? `Migrations batch ${batch}: ${done.join(", ")}`
				: "Database is up to date",
		);
	} finally {
		await knex.destroy();
	}
}

main().catch((e: unknown) => {
	log.error("Migration failed", { err: e });
	process.exit(1);
});
