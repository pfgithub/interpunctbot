// npm run coverage's part in startBot: the bot and edge processes write V8 coverage, and what
// of it is about built/ is kept when they stop.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(
	path.dirname(fileURLToPath(import.meta.url)),
	"../..",
);

/**
 * `npm run coverage` sets BOT_COVERAGE_DIR: the bot and edge processes then write V8
 * coverage (NODE_V8_COVERAGE) into their config dir, and stop() keeps the part about
 * built/ in BOT_COVERAGE_DIR for scripts/coverage-report.mts.
 */
export const COVERAGE_DIR = process.env.BOT_COVERAGE_DIR
	? path.resolve(ROOT, process.env.BOT_COVERAGE_DIR)
	: undefined;
const BUILT_URL = pathToFileURL(path.join(ROOT, "built")).href + "/";

/** Copy the coverage of built/ from `rawDir` into COVERAGE_DIR (the rest is node_modules and node internals, most of the size). */
export function keepBuiltCoverage(rawDir: string, prefix: string): void {
	if (!COVERAGE_DIR || !fs.existsSync(rawDir)) return;
	for (const file of fs.readdirSync(rawDir)) {
		const raw = JSON.parse(
			fs.readFileSync(path.join(rawDir, file), "utf8"),
		) as {
			result: { url: string }[];
			"source-map-cache"?: Record<string, unknown>;
		};
		const result = raw.result.filter((s) => s.url.startsWith(BUILT_URL));
		if (!result.length) continue;
		fs.writeFileSync(
			path.join(COVERAGE_DIR, `${prefix}-${file}`),
			JSON.stringify({ result }),
		);
	}
}
