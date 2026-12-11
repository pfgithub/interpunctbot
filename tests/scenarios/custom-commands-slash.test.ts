// /command: add, remove and list as slash commands, who may use them, what they store and
// the registered payload (the text forms are in custom-commands.test.ts).

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import type { FakeChannel, FakeUser } from "../harness/fake-discord";

const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
const str = (name: string, value: string) => ({ type: 3, name, value });

describe("/command", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		options: unknown[],
	): Promise<{ type: number; flags: number | undefined; content: string }> {
		const ix = t.discord.slashCommand(channel, user, "command", options);
		const r = await t.discord.waitForInteractionResponse(ix);
		return {
			type: r.type,
			flags: r.data?.flags,
			content: t.discord.redact(r.data?.content),
		};
	}

	async function stored(guildId: string): Promise<unknown> {
		const rows = await t.bot.query<{ v: unknown }>(
			`select "searchablePastebins" as v from guilds where id = ?`,
			[guildId],
		);
		return rows[0]?.v == null ? undefined : dbJson(rows[0].v);
	}

	it("registers /command with these options", async () => {
		await t.bot.waitForOutput(/Slash commands up to date!/);
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "command",
		);
		// as the sync compares it with Discord's copy (SlashCommandManager.ts normalizeSCO):
		// null, false and [] are the same as leaving the field out
		const normalized = JSON.parse(JSON.stringify(posted?.body), (_k, v) =>
			v == null || v === false || (Array.isArray(v) && v.length === 0)
				? undefined
				: v,
		);
		expect(normalized).toMatchSnapshot();
	});

	it("add: a name with spaces and capitals, the text as given; then the text command", async () => {
		const s = setup();
		expect(
			await run(s.general, s.owner, [
				sub("add", [
					str("name", "Hello World"),
					str("message", "  hi\nthere  "),
				]),
			]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:success:<id>> Command added. Try it with \`ip!hello world\`",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
			{
			  "hello world": {
			    "text": "hi
			there",
			    "type": "command",
			  },
			}
		`);
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!hello world");
		const reply = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toMatchInlineSnapshot(`
			"<@<user:member>>,  hi
			there"
		`);
	});

	it("add: a name in backticks, a duplicate, a built-in name, a reserved name", async () => {
		const s = setup();
		const add = (name: string) =>
			run(s.general, s.owner, [
				sub("add", [str("name", name), str("message", "hi")]),
			]);
		expect(await add("`faq`")).toMatchInlineSnapshot(`
			{
			  "content": "<:success:<id>> Command added. Try it with \`ip!\\\`faq\\\`\`",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(await add("faq")).toMatchInlineSnapshot(`
			{
			  "content": "<:success:<id>> Command added. Try it with \`ip!faq\`",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(await add("FAQ")).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> That command already exists. Remove it with \`/command remove name:FAQ\`",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(await add("test")).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> That command is already built into interpunct bot. Pick a different name.",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(await add("__proto__")).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> That name is reserved. Pick a different name.",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(await stored(s.guild.id)).toMatchInlineSnapshot(`
			{
			  "\`faq\`": {
			    "text": "hi",
			    "type": "command",
			  },
			  "faq": {
			    "text": "hi",
			    "type": "command",
			  },
			}
		`);
	});

	it("add and remove need Manage Server; list doesn't", async () => {
		const s = setup();
		expect(
			await run(s.general, s.member, [
				sub("add", [str("name", "x"), str("message", "y")]),
			]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(
			await run(s.general, s.member, [sub("remove", [str("name", "x")])]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> You need permisison to \`Manage Server\` to use this command",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(await run(s.general, s.member, [sub("list")]))
			.toMatchInlineSnapshot(`
				{
				  "content": "**Lists**:
				> *No lists yet. Create some with \`ip!lists add\`*",
				  "flags": undefined,
				  "type": 4,
				}
			`);
	});

	it("remove and list", async () => {
		const s = setup();
		await run(s.general, s.owner, [
			sub("add", [str("name", "faq"), str("message", "read it")]),
		]);
		expect(await run(s.general, s.member, [sub("list")]))
			.toMatchInlineSnapshot(`
			{
			  "content": "**Lists**:
			> faq: read it",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(
			await run(s.general, s.owner, [
				sub("remove", [str("name", "nope")]),
			]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:error:<id>> There is no list named nope. See a list of lists using \`ip!lists list\`.
			> More Info: <https://interpunct.info/lists>",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(
			await run(s.general, s.owner, [
				sub("remove", [str("name", "faq")]),
			]),
		).toMatchInlineSnapshot(`
			{
			  "content": "<:success:<id>> List faq removed.",
			  "flags": undefined,
			  "type": 4,
			}
		`);
		expect(await stored(s.guild.id)).toMatchInlineSnapshot(`{}`);
	});
});
