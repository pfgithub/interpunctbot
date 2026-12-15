// Builds the bot, with the features only tests give it (tsconfig.test-build.json), once
// before the scenario tests run them against built/.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export default function setup(): void {
	const root = path.resolve(__dirname, "../..");
	// npm run coverage: start from an empty directory for the bot processes' coverage
	if (process.env.BOT_COVERAGE_DIR) {
		const dir = path.resolve(root, process.env.BOT_COVERAGE_DIR);
		fs.rmSync(dir, { recursive: true, force: true });
		fs.mkdirSync(dir, { recursive: true });
	}
	// SKIP_BUILD=1 when several test runs share one build (e.g. running files in parallel shells)
	if (process.env.SKIP_BUILD) return;
	execFileSync(
		process.execPath,
		[
			path.join(root, "node_modules/typescript/bin/tsc"),
			"-p",
			path.join(root, "tsconfig.test-build.json"),
		],
		{
			cwd: root,
			stdio: "inherit",
		},
	);
}
