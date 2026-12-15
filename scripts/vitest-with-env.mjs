// Runs vitest with environment variables set:
//   node scripts/vitest-with-env.mjs NAME=value… [vitest arguments]
// for npm scripts that need one. `NAME=value vitest …` in package.json works in sh but not
// in Windows' cmd, which npm uses for scripts there.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const env = { ...process.env };
while (args.length && /^[A-Za-z_]\w*=/.test(args[0])) {
	const arg = /** @type {string} */ (args.shift()); // args.length > 0
	const eq = arg.indexOf("=");
	env[arg.slice(0, eq)] = arg.slice(eq + 1);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const vitest = path.join(root, "node_modules", "vitest", "vitest.mjs");
const result = spawnSync(process.execPath, [vitest, ...args], {
	stdio: "inherit",
	env,
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
