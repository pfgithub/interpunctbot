// Where the bot reads its bundled files from and where it writes its state.
//
// appRoot: the directory with package.json, words.json, migrations/, src/**/*.yaml,
// config/emojis/, docgen/doc/… . Found from this file's location, so the bot works
// from any cwd (in production it lives read-only in the Nix store).
//
// stateDir: where the bot writes (.restarting, logs/). INTERPUNCT_STATE_DIR in
// production (systemd StateDirectory); the cwd in development, as before.

import fs from "fs";
import path from "path";

function findAppRoot(): string {
	if (process.env.INTERPUNCT_APP_ROOT) return path.resolve(process.env.INTERPUNCT_APP_ROOT);
	// built/src/paths.js (tsc) or src/paths.ts (ts-node): walk up to package.json
	let dir = __dirname;
	for (;;) {
		if (fs.existsSync(path.join(dir, "package.json"))) return dir;
		const parent = path.dirname(dir);
		if (parent === dir) return process.cwd();
		dir = parent;
	}
}

export const appRoot = findAppRoot();
export const stateDir = path.resolve(process.env.INTERPUNCT_STATE_DIR ?? process.cwd());

/** A bundled, read-only file: appPath("words.json") */
export function appPath(...parts: string[]): string {
	return path.join(appRoot, ...parts);
}

/** A file the bot writes: statePath("logs", id + ".log") */
export function statePath(...parts: string[]): string {
	return path.join(stateDir, ...parts);
}
