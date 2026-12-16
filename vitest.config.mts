import { defineConfig } from "vitest/config";

// Two projects: unit tests import the code directly; scenarios run the built bot, so only
// they build it first (tests/harness/global-setup.ts). `npx vitest run --project unit` runs
// the unit tests without a build.
export default defineConfig({
	test: {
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
					setupFiles: ["tests/unit/setup/text-snapshots.ts"],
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
					// each file boots its own bot process
					pool: "forks",
					testTimeout: 20_000,
					hookTimeout: 60_000,
				},
			},
		],
	},
});
