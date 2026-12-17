import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

// Node keeps the compiled code of the modules it loads here, for the test workers and the
// bot and edge processes they start (each file starts its own): later runs load them faster
process.env.NODE_COMPILE_CACHE ??= new URL(
	"node_modules/.cache/node-compile",
	import.meta.url,
).pathname;

// Two projects: unit tests import the code directly; scenarios run the built bot, so only
// they build it first (tests/harness/global-setup.ts). `npx vitest run --project unit` runs
// the unit tests without a build.
export default defineConfig({
	test: {
		// a scenario file mostly waits for its bot (processes of their own): three files a
		// core (a percentage here can't go past one a core)
		maxWorkers: 3 * availableParallelism(),
		// npm run coverage: this covers the code the tests import directly; the bot
		// processes' coverage comes from sim/start-bot.ts, and
		// scripts/coverage-report.mts merges both
		coverage: {
			provider: "v8",
			reporter: ["json"],
			reportsDirectory: "coverage/vitest",
		},
		projects: [
			{
				test: {
					name: "unit",
					include: ["tests/unit/**/*.test.ts"],
					setupFiles: [
						"tests/unit/setup/fresh-modules.ts",
						"tests/unit/setup/text-snapshots.ts",
					],
					isolate: false,
					testTimeout: 20_000,
				},
			},
			{
				test: {
					name: "scenarios",
					// and tests/gen-docs: the built bot run with --gen-docs, no fake Discord
					include: [
						"tests/scenarios/**/*.test.ts",
						"tests/gen-docs/**/*.test.ts",
					],
					globalSetup: ["tests/harness/global-setup.ts"],
					// the bot processes: a worker's files share them when they can
					// (tests/harness/shared-bots.ts), so its modules stay loaded between files
					pool: "forks",
					isolate: false,
					testTimeout: 20_000,
					hookTimeout: 60_000,
				},
			},
		],
	},
});
