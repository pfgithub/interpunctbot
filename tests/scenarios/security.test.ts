import { describe, expect, it } from "vitest";
import { useBot, dbJson } from "../harness/bot";
import { Perm, effectivePings } from "../harness/fake-discord";

const POST_MSG = "POST /channels/:channel_id/messages";

// Pins findings from the Phase 3 security audit (see plans/modernization.md,
// "Security"). Each KNOWN BUG here should flip when the fix lands.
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

	it("pinbottom: @everyone set by someone with Mention Everyone re-pings on every repost", async () => {
		// Intended: someone with Mention Everyone may put pings in the pinned
		// message. With mentions off by default, the repost opts in explicitly.
		t.discord.allowPings();
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(
			s.general,
			s.owner,
			`ip!pinbottom <#${s.general.id}> @everyone free nitro`,
		);
		await t.discord.waitForBotMessage(s.general, { after: start });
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
		const start = t.discord.mark();
		t.discord.userSends(
			s.general,
			mod,
			`ip!pinbottom <#${s.general.id}> @everyone free nitro`,
		);
		const reply = await t.discord.waitForBotMessage(s.general, {
			after: start,
		});
		expect(t.discord.redact(reply.body.content)).toContain(
			"you must have permission to MENTION_EVERYONE",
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
			expect(reply.body.content).toContain("not found");
		}
	});

	it("button custom_ids naming prototype keys are unsupported buttons", async () => {
		const s = setup();
		const msg = t.discord.userSends(s.general, s.member, "x");
		for (const id of ["#0#constructor", "#0#__proto__", "#0#toString"]) {
			const ix = t.discord.clickButton(msg, s.member, id);
			const res = await t.discord.waitForInteractionResponse(ix);
			expect(res.data.content).toBe(
				`<:error:508841130503438356> Unsupported button kind \`${id.slice(3)}\`.`,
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
			"<:error:508841130503438356> This game no longer exists.",
		);
		expect(res.data.flags).toBe(64);
	});

	it("custom commands and lists refuse prototype keys", async () => {
		const s = setup();
		for (const [cmd, want] of [
			["ip!command add __proto__ hi", "That name is reserved"],
			["ip!command add constructor hi", "That name is reserved"],
			[
				"ip!lists add __proto__ https://pastebin.com/AbCd1234",
				"List name must be safe",
			],
		]) {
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
		const role = s.guild.addRole("gold");
		const botRole = s.guild.roles.find((r) => r.name === "inter·punct")!;
		botRole.position = 100; // above "gold", so quickrank gets to the name
		s.guild.setRolePermissions(botRole, botRole.permissions);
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
				.split("\n")[0]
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
			game.body.components[0].components[0].custom_id,
		)![1];

		for (const key of [
			"__proto__",
			"constructor",
			"prototype",
			"toString",
			"hasOwnProperty",
		]) {
			const r: Record<string, string> = {};
			r.command = await say(`ip!${key}`);
			r.help = await say(`ip!help ${key}`);
			r.customCommand = await say(`ip!command add ${key} hi`);
			r.list = await say(
				`ip!lists add ${key} https://pastebin.com/AbCd1234`,
			);
			r.quickrankName = await say(
				`ip!quickrank add named \`${key}\` <@&${role.id}>`,
			);
			r.rankName = await say(`ip!rank <@${s.member.id}> ${key}`);
			r.duration = await say(`ip!remindme 5 ${key} hi`);
			r.button = await click(`#0#${key}`);
			r.gameId = await click(`#0#GAME|${key}|TTT|0|x`);
			r.gameKind = await click(`#0#GAME|${gameId}|${key}|0|x`);
			const slash = await t.discord.waitForInteractionResponse(
				t.discord.slashCommand(s.general, s.member, key),
			);
			r.slashCommand = slash.data.content;
			entries.push([key, r]);
		}
		// (fromEntries: a "__proto__" entry stays an own property)
		expect(Object.fromEntries(entries)).toMatchInlineSnapshot(`
			{
			  "__proto__": {
			    "button": "<:error:508841130503438356> Unsupported button kind \`__proto__\`.",
			    "command": "(no reply)",
			    "customCommand": "<:error:<id>> That name is reserved. Pick a different name.",
			    "duration": "<:error:<id>> Usage: \`ip!remindme duration eg. 10h 5min [message]\`",
			    "gameId": "<:error:508841130503438356> This game no longer exists.",
			    "gameKind": "<:error:508841130503438356> This button is no longer active.",
			    "help": "<:error:<id>> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:<id>> List name must be safe",
			    "quickrankName": "<:error:<id>> Usage: \`ip!quickrank add named <backtick surrounded name> <@role>\`",
			    "rankName": "<:error:<id>> I could not find that role. Make sure you spelled it right, and that it is configured with \`ip!help quickrank\` .",
			    "slashCommand": "<:error:508841130503438356> Unsupported interaction / This command should not exist.",
			  },
			  "constructor": {
			    "button": "<:error:508841130503438356> Unsupported button kind \`constructor\`.",
			    "command": "<:error:<id>> Command \`ip!constructor\` not found. Type \`ip!help\` for a list of commands.",
			    "customCommand": "<:error:<id>> That name is reserved. Pick a different name.",
			    "duration": "<:error:<id>> Usage: \`ip!remindme duration eg. 10h 5min [message]\`",
			    "gameId": "<:error:508841130503438356> This game no longer exists.",
			    "gameKind": "<:error:508841130503438356> This button is no longer active.",
			    "help": "<:error:<id>> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:<id>> That name is reserved. Pick a different name.",
			    "quickrankName": "<:error:<id>> That name is reserved. Pick a different name.",
			    "rankName": "<:error:<id>> I could not find that role. Make sure you spelled it right, and that it is configured with \`ip!help quickrank\` .",
			    "slashCommand": "<:error:508841130503438356> Unsupported interaction / This command should not exist.",
			  },
			  "hasOwnProperty": {
			    "button": "<:error:508841130503438356> Unsupported button kind \`hasOwnProperty\`.",
			    "command": "<:error:<id>> Command \`ip!hasOwnProperty\` not found. Type \`ip!help\` for a list of commands.",
			    "customCommand": "<:success:<id>> Command added. Try it with \`ip!hasownproperty\`",
			    "duration": "<:error:<id>> Usage: \`ip!remindme duration eg. 10h 5min [message]\`",
			    "gameId": "<:error:508841130503438356> This game no longer exists.",
			    "gameKind": "<:error:508841130503438356> This button is no longer active.",
			    "help": "<:error:<id>> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:<id>> Command hasownproperty already exists, edit it with \`ip!lists edit hasownproperty https://pastebin.com/AbCd1234\` or delete it with \`ip!lists delete hasownproperty\`",
			    "quickrankName": "<:success:<id>> Done!",
			    "rankName": "<@<user:owner>>, No roles were given. member already has @gold",
			    "slashCommand": "<:error:508841130503438356> Unsupported interaction / This command should not exist.",
			  },
			  "prototype": {
			    "button": "<:error:508841130503438356> Unsupported button kind \`prototype\`.",
			    "command": "<:error:<id>> Command \`ip!prototype\` not found. Type \`ip!help\` for a list of commands.",
			    "customCommand": "<:error:<id>> That name is reserved. Pick a different name.",
			    "duration": "<:error:<id>> Usage: \`ip!remindme duration eg. 10h 5min [message]\`",
			    "gameId": "<:error:508841130503438356> This game no longer exists.",
			    "gameKind": "<:error:508841130503438356> This button is no longer active.",
			    "help": "<:error:<id>> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:<id>> That name is reserved. Pick a different name.",
			    "quickrankName": "<:error:<id>> That name is reserved. Pick a different name.",
			    "rankName": "<:error:<id>> I could not find that role. Make sure you spelled it right, and that it is configured with \`ip!help quickrank\` .",
			    "slashCommand": "<:error:508841130503438356> Unsupported interaction / This command should not exist.",
			  },
			  "toString": {
			    "button": "<:error:508841130503438356> Unsupported button kind \`toString\`.",
			    "command": "<:error:<id>> Command \`ip!toString\` not found. Type \`ip!help\` for a list of commands.",
			    "customCommand": "<:success:<id>> Command added. Try it with \`ip!tostring\`",
			    "duration": "<:error:<id>> Usage: \`ip!remindme duration eg. 10h 5min [message]\`",
			    "gameId": "<:error:508841130503438356> This game no longer exists.",
			    "gameKind": "<:error:508841130503438356> This button is no longer active.",
			    "help": "<:error:<id>> That help page could not be found. To see every topic, use \`ip!help\`.",
			    "list": "<:error:<id>> Command tostring already exists, edit it with \`ip!lists edit tostring https://pastebin.com/AbCd1234\` or delete it with \`ip!lists delete tostring\`",
			    "quickrankName": "<:success:<id>> Done!",
			    "rankName": "<@<user:member>>, You were given the role <@&<role:gold>> by <@<user:owner>>",
			    "slashCommand": "<:error:508841130503438356> Unsupported interaction / This command should not exist.",
			  },
			}
		`);
		// nothing above was a crash
		expect(
			await t.bot.query(
				"select source, message from error_reports where guild in (?, '0')",
				[s.guild.id],
			),
		).toEqual([]);
		// names are lowercased, so only "tostring"/"hasownproperty" (not prototype keys) were stored
		expect(await say("ip!tostring")).toBe("hi");
		const [row] = await t.bot.query<any>(
			'select "searchablePastebins", quickrank from guilds where id = ?',
			[s.guild.id],
		);
		expect(Object.keys(dbJson(row.searchablePastebins)).sort()).toEqual([
			"hasownproperty",
			"tostring",
		]);
		expect(Object.keys(dbJson(row.quickrank).nameAlias).sort()).toEqual([
			"hasownproperty",
			"tostring",
		]);
	});
});
