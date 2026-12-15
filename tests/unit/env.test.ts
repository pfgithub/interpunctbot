// src/env.ts: variables whose text carries structure, parsed where they are read.

import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../../src/env";

afterEach(() => vi.unstubAllEnvs());

describe("env.botProcess", () => {
	it("is the launcher's index/count, or undefined", () => {
		vi.stubEnv("INTERPUNCT_BOT_PROCESS", "1/3");
		expect(env.botProcess).toEqual({ index: 1, count: 3 });
		vi.stubEnv("INTERPUNCT_BOT_PROCESS", "1");
		expect(env.botProcess).toBeUndefined();
		vi.stubEnv("INTERPUNCT_BOT_PROCESS", "");
		expect(env.botProcess).toBeUndefined();
	});
	it("KNOWN BUG: takes an index past the count, and no processes", () => {
		vi.stubEnv("INTERPUNCT_BOT_PROCESS", "2/2");
		expect(env.botProcess).toEqual({ index: 2, count: 2 });
		vi.stubEnv("INTERPUNCT_BOT_PROCESS", "0/0");
		expect(env.botProcess).toEqual({ index: 0, count: 0 });
	});
});

describe("process and shard counts", () => {
	it("default to 1 process and Discord's shard count", () => {
		vi.stubEnv("INTERPUNCT_BOT_PROCESSES", "");
		vi.stubEnv("INTERPUNCT_TOTAL_SHARDS", "");
		expect(env.botProcesses).toBe(1);
		expect(env.totalShards).toBeUndefined();
		vi.stubEnv("INTERPUNCT_BOT_PROCESSES", "3");
		vi.stubEnv("INTERPUNCT_TOTAL_SHARDS", "4");
		expect(env.botProcesses).toBe(3);
		expect(env.totalShards).toBe(4);
	});
	it("KNOWN BUG: take counts that aren't whole numbers", () => {
		vi.stubEnv("INTERPUNCT_BOT_PROCESSES", "2.5");
		expect(env.botProcesses).toBe(2.5);
		vi.stubEnv("INTERPUNCT_TOTAL_SHARDS", "1.5");
		expect(env.totalShards).toBe(1.5);
		vi.stubEnv("INTERPUNCT_TOTAL_SHARDS", "-1");
		expect(env.totalShards).toBe(-1);
	});
});

describe("env.extraFeatures", () => {
	it("is the modules, separated like PATH", () => {
		vi.stubEnv(
			"INTERPUNCT_EXTRA_FEATURES",
			["/a.js", "/b.js"].join(path.delimiter),
		);
		expect(env.extraFeatures).toEqual(["/a.js", "/b.js"]);
		vi.stubEnv("INTERPUNCT_EXTRA_FEATURES", "");
		expect(env.extraFeatures).toEqual([]);
	});
});

describe("env.testRandomSeed", () => {
	it("is the seed under test only", () => {
		vi.stubEnv("INTERPUNCT_TEST_RANDOM_SEED", "7");
		vi.stubEnv("NODE_ENV", "test");
		expect(env.testRandomSeed).toBe(7);
		vi.stubEnv("NODE_ENV", "production");
		expect(env.testRandomSeed).toBeUndefined();
	});
});
