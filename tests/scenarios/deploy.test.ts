// Runs the bot the way the NixOS module does (nix/module.nix): from a cwd that
// isn't the app directory, writing only to INTERPUNCT_STATE_DIR, with settings in a
// secret-free JSON file and a systemd credentials directory, behind the edge (which has the
// token; the bot doesn't).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { useBot } from "../harness/bot";

const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-cwd-"));

describe("production layout", () => {
	const t = useBot({
		cwd,
		credentials: true,
		env: {
			INTERPUNCT_STATE_DIR: "{configDir}/state",
			INTERPUNCT_HEARTBEAT: "1",
		},
	});
	afterAll(() => fs.rmSync(cwd, { recursive: true, force: true }));

	it("boots from another cwd, with its settings file and credentials directory", async () => {
		// bundled files (words.json, goi/spyfall data, ticket log template, emojis) are
		// read at startup; a missing one would have crashed the bot before Ready
		const state = path.join(t.bot.configDir, "state");
		expect(fs.readdirSync(cwd)).toEqual([]);
		await vi.waitFor(() =>
			expect(
				fs.existsSync(path.join(state, "heartbeat", "shard-0")),
			).toBe(true),
		);
	});

	it("answers a command", async () => {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		t.discord.userSends(general, member, "ip!help");
		await t.discord.waitForBotMessage(general, { after: start });
	});
});
