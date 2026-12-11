// src/bot/framework/requires.ts: who may run what, from our guild state, with the old
// router's texts.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	checkRequires,
	hasManageBot,
	type Requires,
} from "../../../src/bot/framework/requires";
import { fakeGuildState, testCtx } from "../../../src/bot/framework/testing";
import { guildPayload, role } from "./helpers";

const ALL = Object.values(P).reduce((a, b) => a | b, 0n);
const ow = (id: string, allow: bigint, deny: bigint) => ({
	id,
	type: 0,
	allow: String(allow),
	deny: String(deny),
});

function guilds(botPerms = ALL & ~P.Administrator & ~P.MentionEveryone) {
	return fakeGuildState("100", [
		guildPayload({
			id: "1",
			ownerId: "9",
			botRoles: ["15"],
			roles: [
				role("1", "@everyone", 0, 0n),
				role("10", "server managers", 1, P.ManageGuild),
				role("11", "channel managers", 2, P.ManageChannels),
				role("13", "admins", 3, P.Administrator),
				role("14", "bot managers", 4, 0n),
				role("16", "mentionable", 5, 0n, true),
				role("15", "inter·punct", 6, botPerms),
			],
			channels: [
				{ id: "20" },
				{
					id: "21",
					permission_overwrites: [ow("11", P.ManageMessages, 0n)],
				},
				{
					id: "22",
					permission_overwrites: [ow("15", 0n, P.ManageMessages)],
				},
			],
		}),
	]);
}

async function check(
	req: Requires,
	opts: Parameters<typeof testCtx>[0] & {
		args?: { [k: string]: unknown };
	} = {},
) {
	const ctx = testCtx({ guilds: guilds(), ...opts });
	const denied = await checkRequires(req, ctx, {
		ownerIds: ["7"],
		args: opts.args,
	});
	return denied?.markdown ?? "allowed";
}

describe("requires", () => {
	it("hasManageBot: what manage_bot allows, without a text", async () => {
		const may = (opts: Parameters<typeof testCtx>[0]) =>
			hasManageBot(testCtx({ guilds: guilds(), ...opts }));
		const settings = { getManageBotRole: async () => ({ role: "14" }) };
		expect(await may({})).toBe(false);
		expect(await may({ roles: ["10"] })).toBe(true);
		expect(await may({ userId: "9" })).toBe(true);
		expect(await may({ roles: ["14"], settings })).toBe(true);
		expect(await may({ roles: ["11"], settings })).toBe(false);
		expect(await may({ roles: ["10"], guildId: null })).toBe(false);
	});

	it("manage_bot: Manage Server, Administrator, the owner or the manage-bot role", async () => {
		const req: Requires = { runner: ["manage_bot"] };
		expect(await check(req)).toBe(
			"You need permisison to `Manage Server` to use this command",
		);
		expect(await check(req, { roles: ["10"] })).toBe("allowed");
		expect(await check(req, { roles: ["13"] })).toBe("allowed");
		expect(await check(req, { userId: "9" })).toBe("allowed");
		const settings = { getManageBotRole: async () => ({ role: "14" }) };
		expect(await check(req, { roles: ["14"], settings })).toBe("allowed");
		expect(await check(req, { settings })).toBe(
			"You need permisison to `Manage Server` or the role <@&14> to use this command",
		);
		// named when that doesn't need a mention: a mentionable role, or a bot that may mention everyone
		const mentionable = { getManageBotRole: async () => ({ role: "16" }) };
		expect(await check(req, { settings: mentionable })).toBe(
			"You need permisison to `Manage Server` or the role @mentionable to use this command",
		);
		expect(
			await check(req, {
				settings,
				guilds: guilds(ALL & ~P.Administrator),
			}),
		).toBe(
			"You need permisison to `Manage Server` or the role @bot managers to use this command",
		);
	});

	it("manage_messages_here is checked in the channel; the others guild-wide", async () => {
		expect(
			await check(
				{ runner: ["manage_messages_here"] },
				{ roles: ["11"], channelId: "21" },
			),
		).toBe("allowed");
		expect(
			await check(
				{ runner: ["manage_messages_here"] },
				{ roles: ["11"], channelId: "20" },
			),
		).toBe("You need permisison to `Manage Messages` to use this command");
		expect(
			await check({ runner: ["manage_channels"] }, { roles: ["11"] }),
		).toBe("allowed");
		expect(
			await check(
				{ runner: ["manage_channels", "ban_members"] },
				{ roles: ["11"] },
			),
		).toBe("You need permisison to `Ban Members` to use this command");
		expect(await check({ runner: ["manage_emoji"] })).toBe(
			"You need permisison to `Manage Emojis` to use this command",
		);
	});

	it("manage_messages is checked guild-wide", async () => {
		const req: Requires = { runner: ["manage_messages"] };
		// Manage Messages in #21 only
		expect(await check(req, { roles: ["11"], channelId: "21" })).toBe(
			"You need permisison to `Manage Messages` to use this command",
		);
		expect(await check(req, { roles: ["13"] })).toBe("allowed");
		expect(await check(req, { userId: "9" })).toBe("allowed");
	});

	it("the bot's permissions: here, or in a channel argument", async () => {
		expect(
			await check({ bot: ["manage_messages"] }, { channelId: "20" }),
		).toBe("allowed");
		expect(
			await check({ bot: ["manage_messages"] }, { channelId: "22" }),
		).toBe(
			"<@100> needs permisison to `Manage Messages` to use this command.",
		);
		const inArg: Requires = {
			bot: { in: "target", perms: ["manage_messages"] },
		};
		expect(
			await check(inArg, {
				channelId: "22",
				args: { target: { id: "20" } },
			}),
		).toBe("allowed");
		expect(
			await check(inArg, {
				channelId: "20",
				args: { target: { id: "22" } },
			}),
		).toBe(
			"<@100> needs permission to `Manage Messages` in <#22> to use this command.",
		);
	});

	it("the bot's permissions guild-wide", async () => {
		const req: Requires = {
			bot: { guildWide: true, perms: ["manage_messages"] },
		};
		// denied in #22 by an overwrite, allowed in the server
		expect(await check(req, { channelId: "22" })).toBe("allowed");
		const lacking = fakeGuildState("100", [
			guildPayload({
				id: "1",
				ownerId: "9",
				botRoles: ["15"],
				roles: [
					role("1", "@everyone", 0, 0n),
					role(
						"15",
						"inter·punct",
						1,
						ALL & ~P.Administrator & ~P.ManageMessages,
					),
				],
				channels: [
					{
						id: "20",
						permission_overwrites: [ow("15", P.ManageMessages, 0n)],
					},
				],
			}),
		]);
		expect(await check(req, { guilds: lacking, channelId: "20" })).toBe(
			"<@100> needs permisison to `Manage Messages` to use this command.",
		);
	});

	it("text only, fun, guild, bot owner; in the old router's order", async () => {
		expect(await check({ textOnly: true }, { surface: "slash" })).toBe(
			"This command cannot be used as a slash command :(",
		);
		expect(await check({ textOnly: true }, { surface: "text" })).toBe(
			"allowed",
		);
		const noFun = { getFunEnabled: async () => false };
		expect(
			await check(
				{ fun: true, runner: ["manage_bot"] },
				{ settings: noFun },
			),
		).toBe("Fun is not allowed on this server.");
		expect(await check({ fun: true }, { guildId: null })).toBe("allowed");
		expect(await check({ guild: true }, { guildId: null })).toBe(
			"This command cannot be used in a PM",
		);
		expect(await check({ runner: ["manage_bot"] }, { guildId: null })).toBe(
			"This command cannot be used in a PM",
		);
		expect(await check({ runner: ["bot_owner"] })).toBe(
			"This command can only be used by the hoster of interpunct bot (@pfg#4865)",
		);
		expect(
			await check(
				{ runner: ["bot_owner"] },
				{ userId: "7", guildId: null },
			),
		).toBe("allowed");
	});
});
