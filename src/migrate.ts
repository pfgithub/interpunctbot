// Runs the knex migrations against the configured database (see src/db.ts), then exits.
// Production runs it before the bot starts (ExecStartPre in the NixOS module):
//   node built/src/migrate.js
// Uses the migrations bundled with the app, so it works from any cwd.

import { globalKnex } from "./db";
import { appPath } from "./paths";

async function main(): Promise<void> {
	if (!globalKnex) throw new Error("No database configured");
	try {
		const [batch, done] = await globalKnex.migrate.latest({ directory: appPath("migrations") }) as [number, string[]];
		console.log(done.length ? `Migrations batch ${batch}: ${done.join(", ")}` : "Database is up to date");
	} finally {
		await globalKnex.destroy();
	}
}

main().catch(e => {
	console.error("Migration failed:", e);
	process.exit(1);
});
