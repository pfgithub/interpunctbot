// Node's flags for the processes the tests start, from nix/node-flags.json: the file
// production's flags come from (nix/node-flags.nix), so the tests run under the same
// hardening rather than a copy of it.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);

const FLAGS = JSON.parse(
	fs.readFileSync(path.join(ROOT, "nix", "node-flags.json"), "utf8"),
) as { bot: string[]; launcher: string[]; edge: string[] };

/**
 * A bot process's flags. `noCodeGeneration` adds the launcher's (no eval()/new
 * Function()), which production's bot processes get from the launcher; better-sqlite3,
 * the default test database, builds its row objects with Function(), so only the Postgres
 * runs can.
 */
export function botFlags(noCodeGeneration: boolean): string[] {
	return [...FLAGS.bot, ...(noCodeGeneration ? FLAGS.launcher : [])];
}

/** The edge's flags: the process with the token. */
export const edgeFlags: readonly string[] = FLAGS.edge;
