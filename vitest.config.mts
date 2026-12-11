import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["tests/**/*.test.ts"],
		globalSetup: ["tests/harness/global-setup.ts"],
		// each scenario file boots its own bot process
		pool: "forks",
		testTimeout: 20_000,
		hookTimeout: 60_000,
		// npm run coverage: this covers the code the tests import directly; the bot
		// processes' coverage comes from tests/harness/start-bot.ts, and
		// tools/coverage-report/report.ts merges both
		coverage: {
			provider: "v8",
			reporter: ["json"],
			reportsDirectory: "coverage/vitest",
		},
	},
});
