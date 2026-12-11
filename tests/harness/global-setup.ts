// Builds the bot once before the scenario tests run them against built/.
import { execFileSync } from "node:child_process";
import path from "node:path";

export default function setup(): void {
	// SKIP_BUILD=1 when several test runs share one build (e.g. running files in parallel shells)
	if (process.env.SKIP_BUILD) return;
	const root = path.resolve(__dirname, "../..");
	execFileSync(
		process.execPath,
		[path.join(root, "node_modules/typescript/bin/tsc"), "-p", root],
		{
			cwd: root,
			stdio: "inherit",
		},
	);
}
