// src/bot/framework/requires.ts: who may run what, from our guild state, and the denial
// texts.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { describe, expect, it } from "vitest";
import {
	checkRequires,
	denial,
	type Requires,
} from "../../../../src/bot/framework/requires";
import { fakeGuildState, testCtx } from "../../helpers/test-ctx";
import { guildPayload, role } from "../../helpers/guild-payload";
import { asRoleId } from "../../helpers/ids";
import { markdownOf } from "../../../../src/bot/framework";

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
	return markdownOf(denied) ?? "allowed";
}

describe("requires", () => {
	it("manage_server: Manage Server or Administrator; the old bot manager role no longer counts", async () => {
		const req: Requires = { runner: ["manage_server"] };
		expect(await check(req)).toBe(
			"You need the **Manage Server** permission to do that.",
		);
		expect(await check(req, { roles: ["10"] })).toBe("allowed");
		expect(await check(req, { roles: ["13"] })).toBe("allowed");
		const settings = { loadManageBotRole: async () => asRoleId("16") };
		// someone without the old role gets the plain denial
		expect(await check(req, { settings })).toBe(
			"You need the **Manage Server** permission to do that.",
		);
		// someone with it is told why it stopped working
		expect(await check(req, { roles: ["16"], settings })).toBe(
			"inter·punct's bot manager role was removed, so @mentionable no longer lets you do that. You need **Manage Server** now. A server admin gives permissions to roles in Server Settings → Roles.",
		);
	});

	it("the old bot manager role: every permission the requirement needs is named, whichever is checked first", async () => {
		const settings = { loadManageBotRole: async () => asRoleId("16") };
		const tickets: Requires = {
			runner: ["manage_server", "manage_channels", "manage_roles"],
		};
		expect(await check(tickets, { roles: ["16"], settings })).toBe(
			"inter·punct's bot manager role was removed, so @mentionable no longer lets you do that. You need **Manage Server**, **Manage Channels**, and **Manage Roles** now. A server admin gives permissions to roles in Server Settings → Roles.",
		);
		// only what they lack
		expect(await check(tickets, { roles: ["16", "11"], settings })).toBe(
			"inter·punct's bot manager role was removed, so @mentionable no longer lets you do that. You need **Manage Server** and **Manage Roles** now. A server admin gives permissions to roles in Server Settings → Roles.",
		);
		// Manage Server declared after another permission
		expect(
			await check(
				{ runner: ["ban_members", "manage_server"] },
				{ roles: ["16"], settings },
			),
		).toBe(
			"inter·punct's bot manager role was removed, so @mentionable no longer lets you do that. You need **Ban Members** and **Manage Server** now. A server admin gives permissions to roles in Server Settings → Roles.",
		);
		// with Manage Server, the role isn't why: the plain denial
		expect(await check(tickets, { roles: ["16", "10"], settings })).toBe(
			"You need the **Manage Channels** permission to do that.",
		);
		// a permission the role never stood in for
		expect(
			await check(
				{ runner: ["manage_channels"] },
				{ roles: ["16"], settings },
			),
		).toBe("You need the **Manage Channels** permission to do that.");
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
		).toBe(
			"You need the **Manage Messages** permission in this channel to do that.",
		);
		expect(
			await check({ runner: ["manage_channels"] }, { roles: ["11"] }),
		).toBe("allowed");
		expect(
			await check(
				{ runner: ["manage_channels", "ban_members"] },
				{ roles: ["11"] },
			),
		).toBe("You need the **Ban Members** permission to do that.");
		expect(await check({ runner: ["manage_emoji"] })).toBe(
			"You need the **Manage Expressions** permission to do that.",
		);
	});

	it("manage_messages is checked guild-wide", async () => {
		const req: Requires = { runner: ["manage_messages"] };
		// Manage Messages in #21 only
		expect(await check(req, { roles: ["11"], channelId: "21" })).toBe(
			"You need the **Manage Messages** permission to do that.",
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
			"inter·punct needs the **Manage Messages** permission in this channel to do that. Give it to inter·punct's role in the channel's permissions, then try again.",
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
			"inter·punct needs the **Manage Messages** permission in <#22> to do that. Give it to inter·punct's role in the channel's permissions, then try again.",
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
			"inter·punct needs the **Manage Messages** permission in this server to do that. Give it to inter·punct's role in Server Settings → Roles, then try again.",
		);
	});

	it("text only, fun, guild, bot owner: the first that fails is the answer", async () => {
		expect(await check({ textOnly: true }, { surface: "text" })).toBe(
			"allowed",
		);
		const noFun = { loadFunEnabled: async () => false };
		expect(
			await check(
				{ fun: true, runner: ["manage_server"] },
				{ settings: noFun },
			),
		).toBe(
			"Fun commands and games are turned off on this server. A server admin can turn them on in `/settings` → General.",
		);
		expect(await check({ fun: true }, { guildId: null })).toBe("allowed");
		expect(await check({ guild: true }, { guildId: null })).toBe(
			"You can only do that in a server, not in DMs.",
		);
		expect(
			await check({ runner: ["manage_server"] }, { guildId: null }),
		).toBe("You can only do that in a server, not in DMs.");
		expect(await check({ runner: ["bot_owner"] })).toBe(
			"Only inter·punct's owner can do that.",
		);
		expect(
			await check(
				{ runner: ["bot_owner"] },
				{ userId: "7", guildId: null },
			),
		).toBe("allowed");
	});

	it("denial: the same answer as requires, for a handler's own check", async () => {
		const ctx = testCtx({ guilds: guilds() });
		expect(
			markdownOf(await denial(ctx, { runner: ["manage_server"] })),
		).toBe("You need the **Manage Server** permission to do that.");
		expect(
			await denial(testCtx({ guilds: guilds(), roles: ["10"] }), {
				runner: ["manage_server"],
			}),
		).toBeUndefined();
	});
});
