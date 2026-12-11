// /set: every subcommand as a slash command, who may use it, and what it stores (the same
// settings the text commands change; those are in settings.test.ts).

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";

const EPHEMERAL = 1 << 6;

const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
const str = (name: string, value: string) => ({ type: 3, name, value });
const roleOpt = (name: string, value: string) => ({ type: 8, name, value });

describe("/set", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}
	type S = ReturnType<typeof setup>;

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		options: unknown[],
	): Promise<{ type: number; flags: number | undefined; content: string }> {
		const ix = t.discord.slashCommand(channel, user, "set", options);
		const r = await t.discord.waitForInteractionResponse(ix);
		return {
			type: r.type,
			flags: r.data?.flags,
			content: t.discord.redact(r.data?.content),
		};
	}
	async function column(s: S, name: string): Promise<unknown> {
		const rows = await t.bot.query<Record<string, unknown>>(
			`select ${name} as v from guilds where id = ?`,
			[s.guild.id],
		);
		return rows[0]?.v;
	}

	it("fun: to:disable and to:enable", async () => {
		const s = setup();
		expect(
			await run(s.general, s.owner, [sub("fun", [str("to", "disable")])]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:success:<id>> Fun is no longer allowed on this server.",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(await column(s, "funEnabled")).toBe("false");
		const enabled = await run(s.general, s.owner, [
			sub("fun", [str("to", "enable")]),
		]);
		expect(enabled.content).toMatch(
			/^<:success:<id>> Fun enabled\.\n> Try it out with `ip!\w+`$/,
		);
		expect(await column(s, "funEnabled")).toBe("true");
	});

	it("show_errors: each choice", async () => {
		const s = setup();
		const replies = [];
		for (const v of ["never", "admins", "always"])
			replies.push(
				await run(s.general, s.owner, [
					sub("show_errors", [str("to", v)]),
				]),
			);
		expect(replies).toMatchInlineSnapshot(`
			[
			  {
			    "content": "<:success:<id>> Bot errors will never be shown. If a command is not working and not giving any output, try re-enabling command errors with \`ip!set show errors always\`.
			> Unknown command errors will still be shown to all users. To show them for admins only or disable them entirely, use \`ip!set show unknown command admins\` or \`ip!set show unknown command never\`",
			    "flags": undefined,
			    "type": 4,
			  },
			  {
			    "content": "<:success:<id>> Bot errors will only be shown to members with the \`Manage Server\` permission.
			> Unknown command errors will still be shown to all users. To show them for admins or disable them entirely, use \`ip!set showunknowncommand admins\` or \`ip!set showunknowncommand never\`",
			    "flags": undefined,
			    "type": 4,
			  },
			  {
			    "content": "<:success:<id>> Errors will be shown to all users.",
			    "flags": undefined,
			    "type": 4,
			  },
			]
		`);
		expect(await column(s, "failedPrecheckMessages")).toBe("true");
	});

	it("show_unknown_command: each choice", async () => {
		const s = setup();
		const replies = [];
		for (const v of ["never", "admins", "always"])
			replies.push(
				await run(s.general, s.owner, [
					sub("show_unknown_command", [str("to", v)]),
				]),
			);
		expect(replies).toMatchInlineSnapshot(`
			[
			  {
			    "content": "<:success:<id>> Unknown command messages will be hidden. If a command is not working and not giving any output, try re-enabling unknown command messages with \`ip!set show unknown command always\`",
			    "flags": undefined,
			    "type": 4,
			  },
			  {
			    "content": "<:success:<id>> Unknown command messages will only be shown to members with the \`Manage Server\` permission.",
			    "flags": undefined,
			    "type": 4,
			  },
			  {
			    "content": "<:success:<id>> Unknown command messages will be shown to all users.",
			    "flags": undefined,
			    "type": 4,
			  },
			]
		`);
		expect(await column(s, "unknownCommandMessages")).toBe("true");
	});

	it("manage_bot_role: sets the role", async () => {
		const s = setup();
		const managers = s.guild.addRole("bot managers");
		expect(
			await run(s.general, s.owner, [
				sub("manage_bot_role", [roleOpt("to", managers.id)]),
			]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:success:<id>> set @bot managers",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(dbJson(await column(s, "managebotrole"))).toEqual({
			role: managers.id,
		});
	});

	it("a member without Manage Server is refused, privately, by every subcommand", async () => {
		const s = setup();
		const role = s.guild.addRole("x");
		const replies = [];
		for (const options of [
			[sub("prefix", [str("to", "!")])],
			[sub("fun", [str("to", "disable")])],
			[sub("show_errors", [str("to", "never")])],
			[sub("show_unknown_command", [str("to", "never")])],
			[sub("manage_bot_role", [roleOpt("to", role.id)])],
		])
			replies.push(await run(s.general, s.member, options));
		expect(replies).toMatchInlineSnapshot(`
			[
			  {
			    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			    "flags": 64,
			    "type": 4,
			  },
			  {
			    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			    "flags": 64,
			    "type": 4,
			  },
			  {
			    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			    "flags": 64,
			    "type": 4,
			  },
			  {
			    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			    "flags": 64,
			    "type": 4,
			  },
			  {
			    "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			    "flags": 64,
			    "type": 4,
			  },
			]
		`);
		expect(replies.every((r) => r.flags === EPHEMERAL)).toBe(true);
	});

	it("KNOWN BUG: prefix: spaces only is refused, naming the bot's mention as the current prefix before the server's settings are loaded", async () => {
		const s = setup();
		expect(
			await run(s.general, s.owner, [sub("prefix", [str("to", "   ")])]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> The current prefix for this server is @inter·punct . To change it, use \`@inter·punct set prefix new_prefix\`",
			  "flags": 64,
			  "type": 4,
			}
		`);
	});
});
