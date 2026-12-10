import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["tests/**/*.test.ts"],
		globalSetup: ["tests/harness/global-setup.ts"],
		// each scenario file boots its own bot process
		pool: "forks",
		testTimeout: 20_000,
		hookTimeout: 60_000,
	},
});
