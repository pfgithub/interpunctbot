// Runs the knex migrations against the configured database (see src/db/knex.ts), then exits.
// Production runs it before the bot starts (ExecStartPre in the NixOS module):
//   node built/src/migrate.js
// Uses the migrations bundled with the app, so it works from any cwd.

import { globalKnex } from "./db/knex";
import { appPath } from "./paths";
import { log } from "./observability/log";

async function main(): Promise<void> {
	if (!globalKnex) throw new Error("No database configured");
	try {
		const [batch, done] = (await globalKnex.migrate.latest({
			directory: appPath("migrations"),
		})) as [number, string[]];
		log.info(
			done.length
				? `Migrations batch ${batch}: ${done.join(", ")}`
				: "Database is up to date",
		);
	} finally {
		await globalKnex.destroy();
	}
}

main().catch((e: unknown) => {
	log.error("Migration failed", { err: e });
	process.exit(1);
});
