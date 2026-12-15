import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import {
	Perm,
	effectivePings,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../harness/fake-discord";
import { rowsOf, textOf } from "../harness/layout";

const POST_MSG = "POST /channels/:channel_id/messages";

// Pins the fixes for the security audit's findings (plans/security.md).
describe("security audit", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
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
		const add = rowsOf(page as any)
			.flatMap((r) => r.components)
			.find((c) => c.custom_id?.endsWith("|a")).custom_id;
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
				c.route === POST_MSG &&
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
		const mod = t.discord.makeUser("mod");
		s.guild.everyone.permissions &= ~Perm.MentionEveryone;
		s.guild.addMember(mod, [s.guild.addRole("mod", Perm.ManageGuild)]);
		const saved = await keepAtBottom(s, mod, "@everyone free nitro");
		// the page is redrawn, then a warning follows
		const warning = await t.discord.waitForInteractionResponse(saved, {
			nth: 1,
		});
		expect(textOf(warning.data)).toContain(
			"I took the mentions out: only someone with **Mention Everyone** can put @everyone, @here, members or roles in it.",
		);
		await new Promise((r) => setTimeout(r, 300));
		const after = t.discord.mark();
		t.discord.userSends(s.general, s.member, "hi");
		const post = await t.discord.waitForCall(
			(c) =>
				c.route === POST_MSG &&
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
			expect(reply.body.content).toContain("I don't know the command");
		}
	});

	it("button custom_ids naming prototype keys are unsupported buttons", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "x");
		for (const id of ["#0#constructor", "#0#__proto__", "#0#toString"]) {
			const ix = t.discord.clickButton(msg, s.member, id);
			const res = await t.discord.waitForInteractionResponse(ix);
			expect(res.data.content).toBe(
				"<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			);
			expect(res.data.flags).toBe(64);
		}
	});

	it("a button for a nonexistent game says the game no longer exists", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "x");
		const ix = t.discord.clickButton(msg, s.member, "#0#GAME|zz|TTT|0|x");
		const res = await t.discord.waitForInteractionResponse(ix);
		expect(res.data.content).toBe(
			"<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
		);
		expect(res.data.flags).toBe(64);
	});

	/** The last answer to an interaction, once it has settled (a redraw, then any warning). */
	async function answer(ix: { id: string }): Promise<string> {
		await t.discord.waitForInteractionResponse(ix);
		await new Promise((r) => setTimeout(r, 300));
		const last = t.discord.interactionResponses.get(ix.id)!.at(-1);
		const text = t.discord.redact(textOf(last.data ?? {}));
		// a page redrawn without a warning: the change was taken
		return text.startsWith("## ") ? "(saved)" : text;
	}
	const buttonOf = (msg: FakeMessage, name: string): string =>
		rowsOf(msg as any)
			.flatMap((r) => r.components)
			.find((c) => c.custom_id?.endsWith("|" + name)).custom_id;
	async function openPage(s: ReturnType<typeof setup>, cmd: string) {
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, cmd);
		await t.discord.waitForBotMessage(s.general, { after: start });
		return t.discord.botMessagesIn(s.general).at(-1)!;
	}
	/** The saved replies page (ip!command): Add a reply and its form. */
	async function savedReplies(s: ReturnType<typeof setup>) {
		const page = await openPage(s, "ip!command");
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
		for (const [cmd, want] of [
			[
				"ip!lists add __proto__ https://pastebin.com/AbCd1234",
				"List name must be safe",
			],
		] as [string, string][]) {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, cmd);
			const reply = await t.discord.waitForBotMessage(s.general, {
				after: start,
			});
			expect(reply.body.content).toContain(want);
		}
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
		const botRole = s.guild.roles.find((r) => r.name === "inter·punct")!;
		botRole.position = 100; // above the ranks' roles, so quickrank gets to the name
		s.guild.setRolePermissions(botRole, botRole.permissions);
		await new Promise((r) => setTimeout(r, 300));
		const replies = await savedReplies(s);
		const ranks = await quickrank(s);
		const entries: [string, Record<string, string>][] = [];
		const say = async (text: string) => {
			const start = t.discord.mark();
			t.discord.userSends(s.general, s.owner, text);
			// (unknown commands starting with a non-letter get no reply)
			const reply = await t.discord
				.waitForBotMessage(s.general, { after: start, timeout: 2000 })
				.catch(() => undefined);
			if (!reply) return "(no reply)";
			return t.discord
				.redact(reply.body.content as string)
				.replace(/^<@<user:owner>>, /, "")
				.split("\n")[0]!
				.trim();
		};
		const click = async (id: string) => {
			const msg = t.discord.userSends(s.general, s.member, "x");
			const res = await t.discord.waitForInteractionResponse(
				t.discord.clickButton(msg, s.member, id),
			);
			return res.data.content as string;
		};
		// a real game, to aim buttons with a bad kind at
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.member, "ip!tictactoe");
		const game = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		// the game's id (base 36), from its first button: E|<kind>|<id>|<stage>|<name>
		const gameId = /^#[^#]*#E\|\w+\|([^|]+)\|/.exec(
			rowsOf(game.body)[0]!.components[0].custom_id,
		)![1];

		for (const key of keys) {
			const r: Record<string, string> = {};
			r.command = await say(`ip!${key}`);
			r.help = await say(`ip!help ${key}`);
			r.customCommand = await replies.add(key);
			r.list = await say(
				`ip!lists add ${key} https://pastebin.com/AbCd1234`,
			);
			r.quickrankName = await ranks.add(roles.get(key)!, key);
			r.rankName = await say(`ip!rank <@${s.member.id}> ${key}`);
			r.duration = await say(`ip!remindme 5 ${key} hi`);
			r.button = await click(`#0#${key}`);
			r.gameId = await click(`#0#GAME|${key}|TTT|0|x`);
			r.gameKind = await click(`#0#GAME|${gameId}|${key}|0|x`);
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
			    "button": "<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			    "command": "(no reply)",
			    "customCommand": "<:warning:0> \`__proto__\` can't be a command's name. Choose another.",
			    "duration": "<:error:0> I don\\'t know that unit. Use s, m, h, d, w, mo or y, like 10m.",
			    "gameId": "<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
			    "gameKind": "<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:0> List name must be safe",
			    "quickrankName": "<:warning:0> \`__proto__\` can't be a name. Choose another.",
			    "rankName": "<:error:0> I don\\'t know that rank. See the rank names in \`ip!quickrank\`.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "constructor": {
			    "button": "<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			    "command": "<:error:0> I don't know the command \`ip!constructor\`. To see the commands, use \`ip!help\`.",
			    "customCommand": "<:warning:0> \`constructor\` can't be a command's name. Choose another.",
			    "duration": "<:error:0> I don\\'t know that unit. Use s, m, h, d, w, mo or y, like 10m.",
			    "gameId": "<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
			    "gameKind": "<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:0> That name is reserved. Pick a different name.",
			    "quickrankName": "<:warning:0> \`constructor\` can't be a name. Choose another.",
			    "rankName": "<:error:0> I don\\'t know that rank. See the rank names in \`ip!quickrank\`.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "hasOwnProperty": {
			    "button": "<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			    "command": "<:error:0> I don't know the command \`ip!hasOwnProperty\`. To see the commands, use \`ip!help\`.",
			    "customCommand": "(saved)",
			    "duration": "<:error:0> I don\\'t know that unit. Use s, m, h, d, w, mo or y, like 10m.",
			    "gameId": "<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
			    "gameKind": "<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:0> Command hasownproperty already exists, edit it with \`ip!lists edit hasownproperty https://pastebin.com/AbCd1234\` or delete it with \`ip!command remove hasownproperty\`",
			    "quickrankName": "(saved)",
			    "rankName": "<@<user:member>>, You were given the role <@&<role:gold hasOwnProperty>> by <@<user:owner>>",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "prototype": {
			    "button": "<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			    "command": "<:error:0> I don't know the command \`ip!prototype\`. To see the commands, use \`ip!help\`.",
			    "customCommand": "<:warning:0> \`prototype\` can't be a command's name. Choose another.",
			    "duration": "<:error:0> I don\\'t know that unit. Use s, m, h, d, w, mo or y, like 10m.",
			    "gameId": "<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
			    "gameKind": "<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:0> That name is reserved. Pick a different name.",
			    "quickrankName": "<:warning:0> \`prototype\` can't be a name. Choose another.",
			    "rankName": "<:error:0> I don\\'t know that rank. See the rank names in \`ip!quickrank\`.",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			  "toString": {
			    "button": "<:error:0> I don't have this button anymore, so it does nothing. Use the command again to get new buttons.",
			    "command": "<:error:0> I don't know the command \`ip!toString\`. To see the commands, use \`ip!help\`.",
			    "customCommand": "(saved)",
			    "duration": "<:error:0> I don\\'t know that unit. Use s, m, h, d, w, mo or y, like 10m.",
			    "gameId": "<:error:0> These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
			    "gameKind": "<:error:0> This message is out of date, and I couldn't update it. Use the command again to get a new one.",
			    "help": "<:error:0> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:0> Command tostring already exists, edit it with \`ip!lists edit tostring https://pastebin.com/AbCd1234\` or delete it with \`ip!command remove tostring\`",
			    "quickrankName": "(saved)",
			    "rankName": "<@<user:member>>, You were given the role <@&<role:gold toString>> by <@<user:owner>>",
			    "slashCommand": "<:error:0> This command no longer exists. To see the commands, use </help:<id>>.",
			  },
			}
		`);
		// nothing above was a crash
		expect(
			await t.bot.query(
				"select source, message from error_reports where guild_id in (?, '0')",
				[s.guild.id],
			),
		).toEqual([]);
		// names are lowercased, so only "tostring"/"hasownproperty" (not prototype keys) were stored
		expect(await say("ip!tostring")).toBe("hi");
		const [row] = await t.bot.query<any>(
			"select custom_commands, quickrank from guilds where id = ?",
			[s.guild.id],
		);
		expect(Object.keys(dbJson(row.custom_commands)).sort()).toEqual([
			"hasownproperty",
			"tostring",
		]);
		expect(Object.keys(dbJson(row.quickrank).nameAlias).sort()).toEqual([
			"hasownproperty",
			"tostring",
		]);
	});
});
