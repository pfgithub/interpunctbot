// Saved replies (text custom commands) in Discord's own UI: the /command panel (add, edit,
// rename, delete), and the message menu's Save as a saved reply and Answer with a saved
// reply. The text forms are in custom-commands.test.ts.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { parseFlow, type Step } from "../../sim/flow/format";
import { runFlow } from "../../sim/flow/runner";
import {
	lastMessage,
	panelSession,
	play as playOn,
} from "../harness/features/panels";
import { idOf, textOf } from "../harness/layout";
import { Perm, type FakeMessage, type FakeUser } from "../../sim/fake-discord";

const world = {
	roles: [{ name: "Mod", permissions: ["ManageGuild"] }],
	channels: [{ name: "help" }],
	users: [
		{ name: "owner", owner: true },
		{ name: "mod", roles: ["Mod"] },
		{ name: "member" },
	],
	messages: [
		{ in: "help", from: "mod", content: "Line one\nLine two" },
		{ in: "help", from: "member", content: "how do I apply?" },
	],
};

describe("saved replies: /command and the message menu", () => {
	const t = useBot();

	/** Plays the steps; every one must succeed. */
	async function play(steps: Step[]) {
		const flow = parseFlow({ name: "test", world, steps }, "test");
		const run = await runFlow(t.discord, flow);
		expect(
			run.failed && `${run.failed.text}: ${run.failed.error}`,
		).toBeUndefined();
		return run.session;
	}

	async function stored(guildId: string): Promise<unknown> {
		const rows = await t.bot.query<{ v: unknown }>(
			`select custom_commands as v from guilds where id = ?`,
			[guildId],
		);
		return rows[0]?.v == null ? undefined : dbJson(rows[0].v);
	}

	it("registers /command with no options: it's the panel", async () => {
		await t.bot.waitForEvent({ event: "slashCommandsSynced" });
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "command",
		);
		expect(posted?.body.options ?? []).toEqual([]);
	});

	it("the panel adds a reply, edits its text and name, and an empty text deletes it", async () => {
		const s = await play([
			{ as: "mod", in: "help", slash: "command" },
			{ expect: { last: { contains: "None yet" } } },
			{ click: "Add a reply" },
			{ submit: { Name: "Apply", Reply: "Fill in\nthe form" } },
			{ expect: { last: { contains: ["`ip!apply`", "> the form"] } } },
		]);
		expect(await stored(s.guild.id)).toEqual({
			apply: { type: "reply", text: "Fill in\nthe form" },
		});
		await s.run({ click: "Edit" });
		await s.run({ submit: { Name: "join", Reply: "New text" } });
		expect(await stored(s.guild.id)).toEqual({
			join: { type: "reply", text: "New text" },
		});
		await s.run({ click: "Edit" });
		await s.run({ submit: { Reply: "" } });
		expect(await stored(s.guild.id)).toEqual({});
	}, 60_000);

	it("the panel refuses a built-in name or one that's taken, and keeps the reply", async () => {
		const s = await play([
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{ submit: { Name: "rules", Reply: "Be nice" } },
			{ click: "Add a reply" },
			{ submit: { Name: "RULES", Reply: "Other" } },
			{
				expect: {
					last: { contains: "already a command named `rules`" },
				},
			},
			{ click: "Add a reply" },
			{ submit: { Name: "help", Reply: "x" } },
			{ expect: { last: { contains: "one of my own commands" } } },
		]);
		expect(await stored(s.guild.id)).toEqual({
			rules: { type: "reply", text: "Be nice" },
		});
	}, 60_000);

	it("with a prefix ending in a letter, the panel writes the space members type after it", async () => {
		// as lists add and Save as a saved reply do: `pls rules`
		const guild = t.discord.createGuild();
		guild.addChannel("help");
		await t.bot.query(
			"insert into guilds (id, prefix, custom_commands) values (?, 'pls', ?)",
			[
				guild.id,
				JSON.stringify({ rules: { type: "reply", text: "Be nice" } }),
			],
		);
		t.discord.deliverGuild(guild);
		const session = panelSession(t.discord, guild);
		await playOn(session, [{ as: "owner", in: "help", slash: "command" }]);
		expect(lastMessage(session, "help", "owner")).toMatchInlineSnapshot(`
			"inter·punct (only owner, owner used /command):
			  ## 💬 Saved replies
			  -# Anyone can type one after the prefix, like \`pls rules\`. To answer someone, reply to their message with it, or open the menu on their message: Apps → interpunct → Answer with a saved reply.
			  **\`pls rules\`**
			  > Be nice
			  [‹ All settings]
			  [Edit]
			  [➕ Add a reply] [📜 Add a quote list]"
		`);
	});

	/** A server whose saved replies are `commands` (stored before the bot sees it). */
	async function seeded(commands: Record<string, unknown>) {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("help");
		await t.bot.query(
			"insert into guilds (id, prefix, custom_commands) values (?, 'ip!', ?)",
			[guild.id, JSON.stringify(commands)],
		);
		t.discord.deliverGuild(guild);
		return { guild, channel, owner: guild.owner };
	}

	/** `count` saved replies with 32-letter names and 4 lines of text each. */
	function manyReplies(count: number): Record<string, unknown> {
		const line = "x".repeat(80);
		return Object.fromEntries(
			Array.from({ length: count }, (_, i) => [
				`reply${String(i).padStart(27, "0")}`,
				{ type: "reply", text: [line, line, line, line].join("\n") },
			]),
		);
	}

	it("with many long replies, /command shows the ones that fit and names some of the rest", async () => {
		const s = await seeded(manyReplies(60));
		const ix = t.discord.slashCommand(s.channel, s.owner, "command");
		const answer = await t.discord.waitForInteractionResponse(ix);
		const text = textOf(answer.data);
		// each reply shown has an Edit button; the others after "And", 20 by name
		const shown = (text.match(/\*\*`ip!reply/g) ?? []).length;
		expect(shown).toBeGreaterThan(0);
		expect(shown).toBeLessThan(15);
		expect(text).toMatch(
			new RegExp(`-# And .*, ${60 - shown - 20} more\\.`),
		);
		expect(text.length).toBeLessThanOrEqual(4000);
	});

	it("/command shows quote lists and panels' commands as cards, each with Edit", async () => {
		const s = await seeded({
			rules: { type: "reply", text: "Be nice" },
			maths: { type: "quotes", pasteId: "AbCd1234" },
			roles: { type: "panel", panelName: "rp" },
		});
		const ix = t.discord.slashCommand(s.channel, s.owner, "command");
		const answer = await t.discord.waitForInteractionResponse(ix);
		expect(textOf(answer.data)).toContain(
			"**`ip!maths`** 📜 a quote list\n-# A random quote from <https://pastebin.com/AbCd1234>",
		);
		expect(textOf(answer.data)).toContain(
			"**`ip!roles`** 🔘 a saved panel\n-# Posts the role buttons saved as `rp`.",
		);
	});

	it("Add a quote list stores the paste's id; Edit changes the link and the name; an empty link deletes it", async () => {
		const s = await play([
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a quote list" },
			{
				submit: {
					Name: "Maths",
					"Pastebin link": "https://pastebin.com/AbCd1234",
				},
			},
			{ expect: { last: { contains: "📜 a quote list" } } },
		]);
		expect(await stored(s.guild.id)).toEqual({
			maths: { type: "quotes", pasteId: "AbCd1234" },
		});
		await s.run({ click: "Edit" });
		await s.run({
			submit: {
				Name: "quotes",
				"Pastebin link": "pastebin.com/raw/ZzZz9999",
			},
		});
		expect(await stored(s.guild.id)).toEqual({
			quotes: { type: "quotes", pasteId: "ZzZz9999" },
		});
		await s.run({ click: "Edit" });
		await s.run({ submit: { "Pastebin link": "" } });
		expect(await stored(s.guild.id)).toEqual({});
	}, 60_000);

	it("a quote list's link: a pastebin.com link or a bare id; anything else is refused", async () => {
		const s = await play([{ as: "mod", in: "help", slash: "command" }]);
		for (const [name, link] of [
			["a", "https://pastebin.com/"],
			["b", "https://pastebin.com/AbCd12345"],
			["c", "https://example.com/AbCd1234"],
			["d", "<https://pastebin.com/raw/AbCd1234>"],
			["e", "pastebin.com/EfGh5678"],
			["f", "IjKl9012"],
		] as const) {
			await s.run({ click: "Add a quote list" });
			await s.run({ submit: { Name: name, "Pastebin link": link } });
			if (name === "a")
				expect(lastMessage(s, "help", "mod")).toContain(
					"Give the paste's link on pastebin.com",
				);
		}
		expect(await stored(s.guild.id)).toEqual({
			d: { type: "quotes", pasteId: "AbCd1234" },
			e: { type: "quotes", pasteId: "EfGh5678" },
			f: { type: "quotes", pasteId: "IjKl9012" },
		});
	}, 60_000);

	it("a panel's command: Edit renames it, and an empty name deletes it", async () => {
		const s = await seeded({ roles: { type: "panel", panelName: "rp" } });
		const session = panelSession(t.discord, s.guild);
		await playOn(session, [
			{ as: "owner", in: "help", slash: "command" },
			{ click: "Edit" },
			{ submit: { Name: "getroles" } },
		]);
		expect(await stored(s.guild.id)).toEqual({
			getroles: { type: "panel", panelName: "rp" },
		});
		await playOn(session, [{ click: "Edit" }, { submit: { Name: "" } }]);
		expect(await stored(s.guild.id)).toEqual({});
	}, 60_000);

	it("/command needs Manage Server", async () => {
		await play([
			{ as: "member", in: "help", slash: "command" },
			{ expect: { last: { contains: "Manage Server" } } },
		]);
	}, 60_000);

	it("Save as a saved reply: the message's text, line breaks and all; only for managers", async () => {
		const s = await play([
			{
				as: "member",
				in: "help",
				menu: "interpunct",
				on: { contains: "Line one" },
			},
			{ expect: { last: { buttons: ["View source"] } } },
			{ as: "mod", menu: "interpunct", on: { contains: "Line one" } },
			{ click: "Save as a saved reply" },
			{ submit: { Name: "lines" } },
			{ expect: { last: { contains: "Saved `ip!lines`" } } },
		]);
		expect(await stored(s.guild.id)).toEqual({
			lines: { type: "reply", text: "Line one\nLine two" },
		});
	}, 60_000);

	it("Answer with a saved reply: a reply to the question that notifies who asked, and nothing else", async () => {
		const s = await play([
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{
				submit: {
					Name: "apply",
					Reply: "Fill in the form, <@&1> @everyone",
				},
			},
			{
				as: "member",
				menu: "interpunct",
				on: { contains: "how do I apply" },
			},
			{ click: "Answer with a saved reply" },
			{ submit: { Reply: ["ip!apply"] } },
			{ expect: { last: { contains: "Answered." } } },
		]);
		const posted = t.discord.calls.filter(
			(c) =>
				c.route === "POST /channels/:channel/messages" &&
				t.discord.channels.get(c.params.channel ?? "")?.guild_id ===
					s.guild.id &&
				String(c.body.content ?? "").startsWith("Fill in the form"),
		);
		expect(posted).toHaveLength(1);
		const body = posted[0]!.body;
		expect(body.message_reference?.message_id).toBeDefined();
		expect(body.allowed_mentions).toMatchObject({
			parse: [],
			roles: [],
			users: [],
			replied_user: true,
		});
		expect(s.transcript("help")).toMatch(
			/Answered by @member with `ip!apply`/,
		);
	}, 60_000);

	it("Answer with a saved reply where the bot can't send: says so, and nothing is reported", async () => {
		const s = await play([
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{ submit: { Name: "apply", Reply: "Fill in the form" } },
			{
				editPermissions: {
					channel: "help",
					overwrites: [{ for: "@bot", deny: ["SendMessages"] }],
				},
			},
			{
				as: "member",
				menu: "interpunct",
				on: { contains: "how do I apply" },
			},
			{ click: "Answer with a saved reply" },
			{ submit: { Reply: ["ip!apply"] } },
			{
				expect: {
					last: {
						contains:
							"I couldn't reply there: I can't send messages in that channel.",
					},
				},
			},
		]);
		// nothing posted: the send was refused
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === "POST /channels/:channel/messages" &&
					c.status === 200 &&
					t.discord.channels.get(c.params.channel ?? "")?.guild_id ===
						s.guild.id &&
					String(c.body.content ?? "").startsWith("Fill in the form"),
			),
		).toEqual([]);
	}, 60_000);

	it("Answer with a saved reply only where the member can send: not offered, and refused if lost meanwhile", async () => {
		const deny: Step = {
			editPermissions: {
				channel: "help",
				overwrites: [{ for: "member", deny: ["SendMessages"] }],
			},
		};
		const added: Step[] = [
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{ submit: { Name: "apply", Reply: "Fill in the form" } },
		];
		const ask: Step[] = [
			{
				as: "member",
				menu: "interpunct",
				on: { contains: "how do I apply" },
			},
			{ click: "Answer with a saved reply" },
		];
		// can't send there: the menu doesn't offer it
		const flow = parseFlow(
			{ name: "test", world, steps: [...added, deny, ...ask] },
			"test",
		);
		const run = await runFlow(t.discord, flow);
		expect(run.failed?.text).toContain("Answer with a saved reply");
		// lost Send Messages while the form was open: refused, nothing posted
		await play([
			...added,
			...ask,
			deny,
			{ submit: { Reply: ["ip!apply"] } },
			{
				expect: {
					last: {
						contains:
							"You need **Send Messages** in that channel to answer there.",
					},
				},
			},
		]);
	}, 60_000);

	it('a long saved reply is cut to keep its "Answered by" line', async () => {
		const long = "y".repeat(1990);
		await play([
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{ submit: { Name: "long", Reply: long } },
			{
				as: "member",
				menu: "interpunct",
				on: { contains: "how do I apply" },
			},
			{ click: "Answer with a saved reply" },
			{ submit: { Reply: ["ip!long"] } },
		]);
		const posted = t.discord.calls.filter(
			(c) =>
				c.route === "POST /channels/:channel/messages" &&
				String(c.body.content ?? "").startsWith("yyyy"),
		);
		expect(posted).toHaveLength(1);
		const content = String(posted[0]!.body.content);
		expect(content.length).toBeLessThanOrEqual(2000);
		expect(content).toMatch(/y…\n-# Answered by <@\d+> with `ip!long`$/);
	}, 60_000);

	it("Answer with a saved reply, with more replies than a menu holds: the name is typed", async () => {
		const replies = Object.fromEntries(
			Array.from({ length: 30 }, (_, i) => [
				`r${String(i).padStart(2, "0")}`,
				{ type: "reply", text: `reply ${i}` },
			]),
		);
		const s = await seeded(replies);
		const member = t.discord.createUser("member");
		s.guild.addMember(member);
		const question = t.discord.userSends(s.channel, member, "how do I?");
		const menu = t.discord.messageCommand(question, s.owner, "interpunct");
		await t.discord.waitForInteractionResponse(menu);
		const actions = t.discord.replyMessage(menu);
		const ix = t.discord.clickButton(
			actions,
			s.owner,
			idOf(actions, "Answer with a saved reply"),
		);
		const answer = await t.discord.waitForInteractionResponse(ix);
		const form = answer.data as { custom_id: string };
		expect(JSON.stringify(form)).toContain(
			"Its name, as typed after the prefix. This server has 30 saved replies; /command lists them.",
		);
		const mark = t.discord.mark();
		t.discord.submitLabelledModal(s.channel, s.owner, form.custom_id, {
			name: { type: 4, value: " IP!R27 " },
		});
		const posted = await t.discord.waitForBotMessage(s.channel, {
			after: mark,
		});
		expect(posted.body.content).toMatch(/^reply 27\n-# Answered by/);
		// a name that isn't one of them
		const again = t.discord.clickButton(
			actions,
			s.owner,
			idOf(actions, "Answer with a saved reply"),
		);
		const form2 = (await t.discord.waitForInteractionResponse(again))
			.data as { custom_id: string };
		const r = await t.discord.waitForInteractionResponse(
			t.discord.submitLabelledModal(s.channel, s.owner, form2.custom_id, {
				name: { type: 4, value: "ip!nope" },
			}),
		);
		expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
			`"<:warning:0> There's no saved reply by that name."`,
		);
	});

	it("the panel refuses a name of only spaces, a reply longer than a message, and an edit of a reply removed meanwhile", async () => {
		await play([
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{ submit: { Name: "   ", Reply: "Be nice" } },
			{ expect: { last: { contains: "Give it a name" } } },
			{ click: "Add a reply" },
			{ submit: { Name: "long", Reply: "y".repeat(2001) } },
			{
				expect: {
					last: { contains: "can have at most 2000 characters" },
				},
			},
			{ click: "Add a reply" },
			{ submit: { Name: "apply", Reply: "Fill in the form" } },
			// the mod opens its form; the owner deletes the reply meanwhile
			{ click: "Edit" },
			{ as: "owner", in: "help", slash: "command" },
			{ click: "Edit" },
			{ submit: { Reply: "" } },
			{ as: "mod", submit: { Reply: "New text" } },
			{
				expect: {
					last: { contains: "That one was removed meanwhile." },
				},
			},
		]);
	}, 60_000);

	it("Answer with a saved reply after its reply was removed: the menu's button and the open form say so", async () => {
		const added: Step[] = [
			{ as: "mod", in: "help", slash: "command" },
			{ click: "Add a reply" },
			{ submit: { Name: "apply", Reply: "Fill in the form" } },
		];
		const removed: Step[] = [
			{ as: "owner", in: "help", slash: "command" },
			{ click: "Edit" },
			{ submit: { Reply: "" } },
		];
		const menu: Step = {
			as: "member",
			menu: "interpunct",
			on: { contains: "how do I apply" },
		};
		// removed while the menu was open: the server has none now
		await play([
			...added,
			menu,
			...removed,
			{ as: "member", click: "Answer with a saved reply" },
			{
				expect: {
					last: {
						contains:
							"This server has no saved replies. Add them with",
					},
				},
			},
		]);
		// removed while the form was open
		await play([
			...added,
			menu,
			{ click: "Answer with a saved reply" },
			...removed,
			{ as: "member", submit: { Reply: ["ip!apply"] } },
			{
				expect: {
					last: { contains: "That reply was removed meanwhile." },
				},
			},
		]);
	}, 60_000);

	describe("Save as a saved reply, from the message menu", () => {
		/** `user` opens Apps → interpunct on `target` and presses Save as a saved reply. */
		async function save(
			s: Awaited<ReturnType<typeof seeded>>,
			target: FakeMessage,
			user: FakeUser,
			before?: () => void,
		) {
			const menu = t.discord.messageCommand(target, user, "interpunct");
			await t.discord.waitForInteractionResponse(menu);
			const actions = t.discord.replyMessage(menu);
			before?.();
			return await t.discord.waitForInteractionResponse(
				t.discord.clickButton(
					actions,
					user,
					idOf(actions, "Save as a saved reply"),
				),
			);
		}

		it("a message of the bot's own design: the form has its design code", async () => {
			const s = await seeded({});
			// /diagnose answers with a design everyone in the channel sees
			const diagnose = t.discord.slashCommand(
				s.channel,
				s.owner,
				"diagnose",
			);
			await t.discord.waitForInteractionResponse(diagnose);
			const form = await save(
				s,
				t.discord.replyMessage(diagnose),
				s.owner,
			);
			expect(form.type).toBe(9);
			expect(JSON.stringify(form.data)).toContain(
				"The message's design code. Mentions in it don't ping.",
			);
		});

		it("refused when Manage Server or the message's text went meanwhile", async () => {
			const s = await seeded({});
			const modRole = s.guild.addRole("mod", Perm.ManageGuild);
			const mod = t.discord.createUser("mod");
			s.guild.addMember(mod, [modRole]);
			const message = t.discord.userSends(s.channel, mod, "Be nice");
			let r = await save(s, message, mod, () =>
				s.guild.setRolePermissions(modRole, 0n),
			);
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> You need the **Manage Server** permission to save replies."`,
			);
			// its author took its text away, keeping the picture
			const picture = t.discord.userSends(s.channel, s.owner, "Look", {
				attachments: [
					{
						id: "1",
						filename: "a.png",
						size: 1,
						url: "https://cdn.example/a.png",
						proxy_url: "https://cdn.example/a.png",
					},
				],
			});
			r = await save(s, picture, s.owner, () => {
				picture.content = "";
			});
			expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(
				`"<:error:0> That message has no text to save."`,
			);
		});
	});
});
