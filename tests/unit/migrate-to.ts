// Run the migrations up to and including one, for a test of that migration: the ones after
// it may drop or rename what it works on.

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Knex } from "knex";

const require_ = createRequire(import.meta.url);
export const MIGRATIONS = path.resolve(__dirname, "../../migrations");

/** knex's migration config for the migrations up to `last` (a file name in migrations/). */
export function upTo(last: string): Knex.MigratorConfig {
	return {
		migrationSource: {
			getMigrations: async () =>
				fs
					.readdirSync(MIGRATIONS)
					.filter((f) => f.endsWith(".js") && f <= last)
					.sort(),
			getMigrationName: (m: string) => m,
			getMigration: async (m: string) =>
				require_(path.join(MIGRATIONS, m)) as Knex.Migration,
		},
	};
}
