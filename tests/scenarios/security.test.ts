import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { waitForBot } from "../../sim/fake-discord/waiting";
import {
	Perm,
	effectivePings,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../../sim/fake-discord";
import { idNamed, textOf } from "../harness/layout";

// Pins the fixes for the security audit's findings (plans/security.md).
describe("security audit", () => {
	// pinbottom's 5 s repost throttle takes 0.5 s
	const t = useBot({ timerScale: 10 });

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = guild.addUser("member");
		t.discord.deliverGuild(guild);
		return { guild, general, member, owner: guild.owner };
	}

	/**
	 * `user` keeps `text` at the bottom of #general through the pinbottom page (ip!pinbottom,
	 * then Keep a message at the bottom and its form); the form's answer.
	 */
	async function keepAtBottom(
		s: ReturnType<typeof setup>,
		user: FakeUser,
		text: string,
	) {
		const start = t.discord.mark();
		t.discord.userSends(s.general, user, "ip!pinbottom");
		await t.discord.waitForBotMessage(s.general, { after: start });
		const page = t.discord.botMessagesIn(s.general).at(-1)!;
		const add = idNamed(page, "a");
		const form = await t.discord.waitForInteractionResponse(
			t.discord.clickButton(page, user, add),
		);
		const submit = t.discord.submitLabelledModal(
			s.general,
			user,
			form.data.custom_id,
			{
				channel: { type: 8, values: [s.general.id] },
				message: { type: 4, value: text },
			},
			{ message: page },
		);
		await t.discord.waitForInteractionResponse(submit);
		return submit;
	}

	it("pinbottom: @everyone set by someone with Mention Everyone re-pings on every repost", async () => {
		// Intended: someone with Mention Everyone may put pings in the pinned
		// message. With mentions off by default, the repost opts in explicitly.
		t.discord.allowPings();
		const s = setup();
		await keepAtBottom(s, s.owner, "@everyone free nitro");
		const after = t.discord.mark();
		t.discord.userSends(s.general, s.member, "hi");
		const post = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage &&
				c.body?.content === "@everyone free nitro",
			{ after },
		);
		expect(post.body.allowed_mentions).toEqual({
			parse: ["everyone"],
			users: [],
			roles: [],
		});
	});

	it("pinbottom: mentions are stripped for someone without Mention Everyone", async () => {
		const s = setup();
		const mod = t.discord.createUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const saved = await keepAtBottom(s, mod, "@everyone free nitro");
		// the page is redrawn, then a warning follows
		const warning = await t.discord.waitForInteractionResponse(saved, {
			nth: 1,
		});
		expect(textOf(warning.data)).toContain(
			"The mentions were taken out: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.",
		);
		await waitForBot(t.discord);
		const after = t.discord.mark();
		t.discord.userSends(s.general, s.member, "hi");
		const post = await t.discord.waitForCall(
			(c) =>
				c.route === ROUTES.postMessage &&
				/free nitro/.test(c.body?.content ?? ""),
			{ after },
		);
		expect(post.body.content).not.toContain("@everyone");
		expect(post.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
	});

	it("harness: a bot message pings what Discord would ping (no allowed_mentions = everything)", () => {
		const content =
			"@everyone <@&1234567890123456789> <@1234567890123456780>";
		expect(effectivePings({ content })).toEqual([
			"@everyone",
			"<@&1234567890123456789>",
		]);
		expect(
			effectivePings({ content, allowed_mentions: { parse: [] } }),
		).toEqual([]);
		expect(
			effectivePings({ content, allowed_mentions: { parse: ["users"] } }),
		).toEqual([]);
		expect(
			effectivePings({
				content,
				allowed_mentions: { parse: ["everyone"] },
			}),
		).toEqual(["@everyone"]);
		expect(
			effectivePings({
				content,
				allowed_mentions: { roles: ["1234567890123456789"] },
			}),
		).toEqual(["<@&1234567890123456789>"]);
		expect(
			effectivePings({
				content: "@here",
				allowed_mentions: { parse: ["roles"] },
			}),
		).toEqual([]);
	});

	it("help with a prototype key is a normal not-found", async () => {
		const s = setup();
		for (const key of ["__proto__", "constructor"]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, `ip!help ${key}`);
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(reply.body.content).toContain(
				"That help page could not be found",
			);
		}
	});

	it("text commands named after prototype keys are not found", async () => {
		const s = setup();
		for (const key of [
			"constructor",
			"toString",
			"hasOwnProperty",
			"valueOf",
		]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.member, `ip!${key}`);
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(reply.body.content).toContain("There's no command");
		}
	});

	it("a button for a nonexistent game says the game no longer exists", async () => {
		const s = setup();
		// a game's button from before games were stored as elements; its row is gone
		const id = "#0#GAME|zz|TTT|0|x";
		const msg = t.discord.botMessageWith(s.general, [id]);
		const ix = t.discord.clickButton(msg, s.member, id);
		const res = await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.redact(res.data.content)).toBe(
			"<:error:0> These buttons stopped working because nobody used them for 90 days. To get new ones, use </play:<id>>.",
		);
		expect(res.data.flags).toBe(64);
	});

	/** The last answer to an interaction, once it has settled (a redraw, then any warning). */
	async function answer(ix: { id: string }): Promise<string> {
		await t.discord.waitForInteractionResponse(ix);
		await waitForBot(t.discord);
		const last = t.discord.interactionResponses.get(ix.id)!.at(-1);
		const text = t.discord.redact(textOf(last!.data ?? {}));
		// a page redrawn without a warning: the change was taken
		return text.startsWith("## ") ? "(saved)" : text;
	}
	const buttonOf = (msg: FakeMessage, name: string): string =>
		idNamed(msg, name);
	async function openPage(s: ReturnType<typeof setup>, cmd: string) {
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, cmd);
		await t.discord.waitForBotMessage(s.general, { after: start });
		return t.discord.botMessagesIn(s.general).at(-1)!;
	}
	/** The saved replies page (ip!savedreplies): Add a reply and its form. */
	async function savedReplies(s: ReturnType<typeof setup>) {
		const page = await openPage(s, "ip!savedreplies");
		return {
			async add(name: string) {
				const form = await t.discord.waitForInteractionResponse(
					t.discord.clickButton(page, s.owner, buttonOf(page, "a")),
				);
				return await answer(
					t.discord.submitLabelledModal(
						s.general,
						s.owner,
						form.data.custom_id,
						{
							name: { type: 4, value: name },
							text: { type: 4, value: "hi" },
						},
						{ message: page },
					),
				);
			},
			/** Add a quote list named `name` */
			async addList(name: string) {
				const form = await t.discord.waitForInteractionResponse(
					t.discord.clickButton(page, s.owner, buttonOf(page, "l")),
				);
				return await answer(
					t.discord.submitLabelledModal(
						s.general,
						s.owner,
						form.data.custom_id,
						{
							name: { type: 4, value: name },
							link: {
								type: 4,
								value: "https://pastebin.com/AbCd1234",
							},
						},
						{ message: page },
					),
				);
			},
		};
	}
	/** The quickrank page (ip!quickrank): Add a rank for `role` with the name `name`. */
	async function quickrank(s: ReturnType<typeof setup>) {
		const page = await openPage(s, "ip!quickrank");
		return {
			async add(role: FakeRole, name: string) {
				await answer(
					t.discord.clickButton(page, s.owner, buttonOf(page, "n")),
				);
				await answer(
					t.discord.chooseInSelect(
						page,
						s.owner,
						buttonOf(page, "v,role"),
						[role.id],
						{
							roles: {
								[role.id]: { id: role.id, name: role.name },
							},
						},
					),
				);
				const form = await t.discord.waitForInteractionResponse(
					t.discord.clickButton(page, s.owner, buttonOf(page, "x")),
				);
				const named = await answer(
					t.discord.submitLabelledModal(
						s.general,
						s.owner,
						form.data.custom_id,
						{ names: { type: 4, value: name } },
						{ message: page },
					),
				);
				if (named.includes("can't be a name")) {
					await answer(
						t.discord.clickButton(
							page,
							s.owner,
							buttonOf(page, "c"),
						),
					);
					return named;
				}
				return await answer(
					t.discord.clickButton(page, s.owner, buttonOf(page, "s")),
				);
			},
		};
	}

	it("custom commands and lists refuse prototype keys", async () => {
		const s = setup();
		const replies = await savedReplies(s);
		for (const name of ["__proto__", "constructor"])
			expect(await replies.add(name)).toContain(
				"can't be a command's name. Choose another.",
			);
		for (const name of ["__proto__", "constructor"])
			expect(await replies.addList(name)).toContain(
				"can't be a command's name. Choose another.",
			);
	});

	// Every place user text becomes a lookup key, fed the classic prototype keys.
	// None of them may crash, reach Object.prototype, or be stored as a name.
	it("prototype keys in every user-text lookup", async () => {
		const s = setup();
		const keys = [
			"__proto__",
			"constructor",
			"prototype",
			"toString",
			"hasOwnProperty",
		];
		// a role for each name's rank
		const roles = new Map(
			keys.map((k) => [k, s.guild.addRole("gold " + k)]),
		);
		const botRole = s.guild.botRole;
		botRole.position = 100; // above the ranks' roles, so quickrank gets to the name
		s.guild.setRolePermissions(botRole, botRole.permissions);
		await t.discord.eventsHandled();
		const replies = await savedReplies(s);
		const ranks = await quickrank(s);
		const entries: [string, Record<string, string>][] = [];
		const say = async (text: string) => {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, text);
			// once the bot has handled it, its reply (if any) has been sent: unknown
			// commands starting with a non-letter get none
			await t.discord.barrier(s.general);
			const reply = t.discord.callsSince(
				start,
				(c) =>
					c.route === ROUTES.postMessage &&
					c.params.channel === s.general.id,
			)[0];
			if (!reply) return "(no reply)";
			return t.discord
				.redact(textOf(reply.body))
				.replace(/^<@<user:owner>>, /, "")
				.split("\n")[0]!
				.trim();
		};
		for (const key of keys) {
			const r: Record<string, string> = {};
			r.command = await say(`ip!${key}`);
			r.help = await say(`ip!help ${key}`);
			r.customCommand = await replies.add(key);
			r.list = await replies.addList(key);
			r.quickrankName = await ranks.add(roles.get(key)!, key);
			r.rankName = await say(`ip!rank <@${s.member.id}> ${key}`);
			r.duration = await say(`ip!remindme 5 ${key} hi`);
			const slash = await t.discord.waitForInteractionResponse(
				t.discord.slashCommand(s.general, s.member, key),
			);
			r.slashCommand = slash.data.content.replace(
				/<\/(\w+):\d+>/g,
				"</$1:<id>>",
			);
			entries.push([key, r]);
		}
		// (fromEntries: a "__proto__" entry stays an own property)
		expect(Object.fromEntries(entries)).toMatchInlineSnapshot(`
			{
			  "__proto__": {
			    "command": "(no reply)",
			    "customCommand": "<:warning:0> \`__proto__\` can't be a command's name. Choose another.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "duration": "<:error:0> That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:warning:0> \`__proto__\` can't be a command's name. Choose another.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "quickrankName": "<:warning:0> \`__proto__\` can't be a name. Choose another.
			-# What you typed is kept on the page: change it there before you save the rank.",
			    "rankName": "<:error:0> There's no rank by that name. See the rank names in \`ip!quickrank\`.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "constructor": {
			    "command": "<:error:0> There's no command \`ip!constructor\`. To see the commands, use </help:<id>>.",
			    "customCommand": "<:warning:0> \`constructor\` can't be a command's name. Choose another.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "duration": "<:error:0> That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:warning:0> \`constructor\` can't be a command's name. Choose another.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "quickrankName": "<:warning:0> \`constructor\` can't be a name. Choose another.
			-# What you typed is kept on the page: change it there before you save the rank.",
			    "rankName": "<:error:0> There's no rank by that name. See the rank names in \`ip!quickrank\`.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "hasOwnProperty": {
			    "command": "<:error:0> There's no command \`ip!hasOwnProperty\`. To see the commands, use </help:<id>>.",
			    "customCommand": "(saved)",
			    "duration": "<:error:0> That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:warning:0> There's already a command named \`hasownproperty\`: choose another name, or edit that one with </savedreplies:<id>>.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "quickrankName": "(saved)",
			    "rankName": "<@<user:member>> got <@&<role:gold hasOwnProperty>>, from <@<user:owner>>.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "prototype": {
			    "command": "<:error:0> There's no command \`ip!prototype\`. To see the commands, use </help:<id>>.",
			    "customCommand": "<:warning:0> \`prototype\` can't be a command's name. Choose another.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "duration": "<:error:0> That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:warning:0> \`prototype\` can't be a command's name. Choose another.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "quickrankName": "<:warning:0> \`prototype\` can't be a name. Choose another.
			-# What you typed is kept on the page: change it there before you save the rank.",
			    "rankName": "<:error:0> There's no rank by that name. See the rank names in \`ip!quickrank\`.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "toString": {
			    "command": "<:error:0> There's no command \`ip!toString\`. To see the commands, use </help:<id>>.",
			    "customCommand": "(saved)",
			    "duration": "<:error:0> That isn't a unit of time. Use s, m, h, d, w, mo or y, like 10m.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:warning:0> There's already a command named \`tostring\`: choose another name, or edit that one with </savedreplies:<id>>.
			-# Kept as you typed it in </savedreplies:<id>>: it doesn't run until that's fixed with its **Edit**.",
			    "quickrankName": "(saved)",
			    "rankName": "<@<user:member>> got <@&<role:gold toString>>, from <@<user:owner>>.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			}
		`);
		// nothing above was a crash in this server (the scenario files share the database, so
		// the reports without a server ('0') may be other files'; this bot's own are failed by
		// the harness, which fails a test whose bot logged an error)
		expect(
			await t.bot.query(
				"select source, message from error_reports where guild_id = ?",
				[s.guild.id],
			),
		).toEqual([]);
		// names are lowercased, so only "tostring"/"hasownproperty" (not prototype keys) were
		// stored as names; the others are kept as typed under keys that aren't names
		expect(await say("ip!tostring")).toBe("hi");
		const [row] = await t.bot.query<any>(
			"select custom_commands, quickrank from guilds where id = ?",
			[s.guild.id],
		);
		const commands = Object.entries<{ type: string }>(
			dbJson(row.custom_commands),
		);
		expect(
			commands
				.filter(([, c]) => c.type !== "draft")
				.map(([k]) => k)
				.sort(),
		).toEqual(["hasownproperty", "tostring"]);
		expect(
			commands.every(
				([k, c]) => (c.type === "draft") === /^ \d+$/.test(k),
			),
		).toBe(true);
		expect(Object.keys(dbJson(row.quickrank).byName).sort()).toEqual([
			"hasownproperty",
			"tostring",
		]);
	});
});
