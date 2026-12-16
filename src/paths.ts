// Where the bot reads its bundled files from and where it writes its state.
//
// appRoot: the directory with package.json, migrations/, the games' data files
// (getting-over-it/goi.json, random-word/words.txt) and the emoji pictures (assets/emojis/).
// Found from this file's location, so the bot works from any cwd (in production it lives
// read-only in the Nix store).
//
// stateDir: where the bot writes (.restarting, heartbeat/). INTERPUNCT_STATE_DIR in
// production (systemd StateDirectory); the cwd in development.
//
// configPath: the development and test config directory (config.json, knexfile.json).
//
// All are worked out on first use, not on import.

import fs from "fs";
import path from "path";
import { env } from "./env";

/** A bundled, read-only file: appPath("assets/emojis") */
export function appPath(...parts: string[]): string {
	return path.join((appRoot ??= findAppRoot()), ...parts);
}

/**
 * A file in the development and test config directory: INTERPUNCT_CONFIG_DIR, or ./config
 * (configPath("knexfile.json")).
 */
export function configPath(...parts: string[]): string {
	return path.join(
		env.configDir ?? path.join(process.cwd(), "config"),
		...parts,
	);
}

/** A file the bot writes: statePath(".restarting") */
export function statePath(...parts: string[]): string {
	return path.join(path.resolve(env.stateDir ?? process.cwd()), ...parts);
}

let appRoot: string | undefined;

function findAppRoot(): string {
	if (env.appRoot) return path.resolve(env.appRoot);
	// built/src/paths.js (tsc) or src/paths.ts (vitest): walk up to package.json
	let dir = __dirname;
	for (;;) {
		if (fs.existsSync(path.join(dir, "package.json"))) return dir;
		const parent = path.dirname(dir);
		if (parent === dir) return process.cwd();
		dir = parent;
	}
}
