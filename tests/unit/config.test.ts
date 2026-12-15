// src/config.ts: the settings file's keys, their defaults, and where listing tokens come from.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

let dir: string;
beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), "interpunct-config-"));
	vi.resetModules();
});
afterEach(() => {
	vi.unstubAllEnvs();
	fs.rmSync(dir, { recursive: true, force: true });
});

async function load(settings: unknown, credentials?: Record<string, string>) {
	const file = path.join(dir, "settings.json");
	if (settings !== undefined)
		fs.writeFileSync(file, JSON.stringify(settings));
	vi.stubEnv("INTERPUNCT_CONFIG_FILE", file);
	if (credentials) {
		const creds = path.join(dir, "credentials");
		fs.mkdirSync(creds);
		for (const [name, value] of Object.entries(credentials))
			fs.writeFileSync(path.join(creds, name), value + "\n");
		vi.stubEnv("CREDENTIALS_DIRECTORY", creds);
	} else {
		vi.stubEnv("CREDENTIALS_DIRECTORY", "");
	}
	return await import("../../src/config");
}

test("no settings file: no owners, no testing users, no sync, reconciliation on", async () => {
	const { globalConfig, listingToken } = await load(undefined);
	expect(globalConfig).toEqual({
		owners: [],
		testing: { users: [] },
		syncSlashCommands: false,
		reconcileRemovedGuilds: "on",
	});
	expect(listingToken("top.gg")).toBeUndefined();
});

test("owner and owners are merged; testing.users and syncSlashCommands are read", async () => {
	const { globalConfig } = await load({
		owner: "1",
		owners: ["2", "3"],
		testing: { users: ["4"] },
		syncSlashCommands: true,
		reconcileRemovedGuilds: "off",
	});
	expect(globalConfig).toEqual({
		owners: ["1", "2", "3"],
		testing: { users: ["4"] },
		syncSlashCommands: true,
		reconcileRemovedGuilds: "off",
	});
});

test("the old slashCommandServer key turns the sync on; syncSlashCommands wins over it", async () => {
	expect(
		(await load({ slashCommandServer: "123" })).globalConfig
			.syncSlashCommands,
	).toBe(true);
	vi.resetModules();
	fs.rmSync(path.join(dir, "settings.json"));
	expect(
		(await load({ slashCommandServer: "123", syncSlashCommands: false }))
			.globalConfig.syncSlashCommands,
	).toBe(false);
});

test("an unknown reconcileRemovedGuilds value means dry-run", async () => {
	const { globalConfig } = await load({ reconcileRemovedGuilds: "of" });
	expect(globalConfig.reconcileRemovedGuilds).toBe("dry-run");
});

test("listing tokens: the credential first, then the settings file; never in globalConfig", async () => {
	const { globalConfig, listingToken } = await load(
		{ listings: { "top.gg": "from-file", "discord.bots.gg": "file-dbg" } },
		{ "listing_discord.bots.gg": "from-credential" },
	);
	expect(listingToken("discord.bots.gg")).toBe("from-credential");
	expect(listingToken("top.gg")).toBe("from-file");
	expect(JSON.stringify(globalConfig)).not.toContain("from-file");
});

test("importing reads nothing: the file is read when a setting is first used", async () => {
	const { globalConfig } = await load(undefined);
	fs.writeFileSync(
		path.join(dir, "settings.json"),
		JSON.stringify({ owners: ["5"] }),
	);
	expect(globalConfig.owners).toEqual(["5"]);
});

test("a settings file that isn't JSON throws", async () => {
	fs.writeFileSync(path.join(dir, "settings.json"), "{");
	const { globalConfig } = await load(undefined);
	expect(() => globalConfig.owners).toThrow(SyntaxError);
});

test("keys it doesn't know are ignored", async () => {
	const { globalConfig } = await load({ owners: ["1"], colour: "blue" });
	expect(globalConfig.owners).toEqual(["1"]);
});

test("a key of the wrong type stops the bot, naming the key", async () => {
	const owners = (await load({ owners: "123" })).globalConfig;
	expect(() => owners.owners).toThrow(/"owners" must be a list of strings/);
	for (const [settings, message] of [
		[{ owner: 1 }, /"owner" must be a string/],
		[
			{ testing: { users: [1] } },
			/"testing.users" must be a list of strings/,
		],
		[{ testing: [] }, /"testing" must be an object/],
		[
			{ syncSlashCommands: "yes" },
			/"syncSlashCommands" must be true or false/,
		],
		[{ listings: { "top.gg": 5 } }, /"listings.top.gg" must be a string/],
		[["owners"], /must be a JSON object/],
	] as const) {
		vi.resetModules();
		fs.rmSync(path.join(dir, "settings.json"));
		const { globalConfig } = await load(settings);
		expect(() => globalConfig.owners).toThrow(message);
	}
});

test("a key set to null is as good as left out", async () => {
	const { globalConfig } = await load({ owners: null, testing: null });
	expect(globalConfig.owners).toEqual([]);
	expect(globalConfig.testing).toEqual({ users: [] });
});
