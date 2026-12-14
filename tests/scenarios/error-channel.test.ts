// The error reporting channel (config `errorReporting.channel`, src/bot/events/error-channel.ts):
// a setting stored as malformed JSON is reported there. Only SQLite can store malformed JSON
// (Postgres's json columns refuse it).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { snowflake } from "../harness/fake-discord";
import { useBot } from "../harness/bot";

const guildId = snowflake();
const channelId = snowflake();
const configFile = path.join(
	fs.mkdtempSync(path.join(os.tmpdir(), "ipbot-errchan-")),
	"config.json",
);
fs.writeFileSync(
	configFile,
	JSON.stringify({
		owners: [],
		slashCommandServer: "0",
		listings: {},
		testing: { users: [] },
		errorReporting: { server: guildId, channel: channelId },
	}),
);

describe.skipIf(!!process.env.TEST_PG_URL)("error reporting channel", () => {
	const t = useBot({
		env: { INTERPUNCT_CONFIG_FILE: configFile },
		beforeStart: async (query) => {
			await query(
				"insert into guilds (id, prefix, events) values (?, 'ip!', ?)",
				[guildId, "{not json"],
			);
		},
	});

	it("gets the report of a malformed setting, without pings", async () => {
		const guild = t.discord.createGuild({ id: guildId });
		const channel = guild.addChannel("errors", { id: channelId });
		t.discord.deliverGuild(guild);
		const start = t.discord.mark();
		// a member join reads the welcome/goodbye setting (`events`)
		guild.addMember(t.discord.makeUser("joiner"));
		const report = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(report.body.content).toMatch(
			/^ERROR CODE: `undefined`!!\. \n\nThere was an error\n\n\*\*Stacktrace\*\*:\n```\nError: Malformed JSON \(9 chars\)\n/,
		);
		expect(report.body.allowed_mentions).toEqual({ parse: [] });
	});
});
