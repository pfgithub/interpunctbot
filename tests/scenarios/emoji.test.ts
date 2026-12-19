// /emoji: who can use one of the server's emojis, and the role menu that chooses; the old
// emoji restrict / unrestrict / inspect say where they went.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { replyTo } from "../harness/conversation";
import { Panel } from "../harness/features/panels";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../../sim/fake-discord";

const EMOJI_PATCH = "PATCH /guilds/:guild/emojis/:emoji";

describe("emoji", () => {
	const t = useBot();

	function setup(opts: { botPermissions?: bigint } = {}) {
		const guild = t.discord.createGuild(opts);
		const channel = guild.addChannel("general");
		const member = guild.addUser("member");
		const vip = guild.addRole("vip");
		const mods = guild.addRole("mods");
		t.discord.deliverGuild(guild);
		const emoji = t.discord.addEmoji(guild, "pog");
		return { guild, channel, member, owner: guild.owner, emoji, vip, mods };
	}

	const cmd = (channel: FakeChannel, user: FakeUser, text: string) =>
		replyTo(t.discord, channel, user, text);

	/** `/emoji emoji:<id>` by `user`: the private page, to press. */
	async function open(s: ReturnType<typeof setup>, user: FakeUser) {
		t.discord.storeInteractionReplies = true;
		const ix = t.discord.slashCommand(s.channel, user, "emoji", [
			{ type: 3, name: "emoji", value: s.emoji.id },
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.data.flags & 64).toBe(64);
		return new Panel(t.discord, t.discord.replyMessage(ix), user);
	}

	it("the role menu chooses who can use it, all at once; Let everyone use it undoes it", async () => {
		const s = setup();
		const page = await open(s, s.owner);
		expect(t.discord.redact(page.text)).toMatchInlineSnapshot(`
			"## <:pog:<emoji:pog>> \`:pog:\`
			Everyone can use it.
			-# Members with any of the roles can use it, in messages and reactions. Nobody chosen: everyone can."
		`);
		expect(page.button("Let everyone use it")).toBeUndefined();
		const start = t.discord.mark();
		await page.choose("Roles that can use it", [s.vip.id, s.mods.id]);
		expect(t.discord.redact(page.text)).toMatchInlineSnapshot(`
			"## <:pog:<emoji:pog>> \`:pog:\`
			Only members with <@&<role:vip>> or <@&<role:mods>> can use it.
			-# Members with any of the roles can use it, in messages and reactions. Nobody chosen: everyone can."
		`);
		expect(s.emoji.roles).toEqual([s.vip.id, s.mods.id]);
		await page.press("Let everyone use it");
		expect(s.emoji.roles).toEqual([]);
		expect(t.discord.redact(page.text)).toContain("Everyone can use it.");
		expect(
			t.discord
				.callsSince(start, (c) => c.route === EMOJI_PATCH)
				.map((c) => [
					c.body.roles.length,
					t.discord.redact(c.auditLogReason),
				]),
		).toEqual([
			[2, "Changed by owner (<user:owner>)"],
			[0, "Changed by owner (<user:owner>)"],
		]);
	});

	it("anyone can see who can use it; only Manage Expressions changes it", async () => {
		const s = setup();
		s.emoji.roles = [s.vip.id];
		const page = await open(s, s.member);
		expect(t.discord.redact(page.text)).toMatchInlineSnapshot(`
			"## <:pog:<emoji:pog>> \`:pog:\`
			Only members with <@&<role:vip>> can use it.
			-# Who can use it is set by members with **Manage Expressions**."
		`);
		expect(page.select("Roles that can use it")).toBeUndefined();
		expect(page.button("Let everyone use it")).toBeUndefined();
		expect(page.button("Picture")?.url).toBe(
			`https://cdn.discordapp.com/emojis/${s.emoji.id}.png`,
		);
	});

	it("a member without Manage Expressions pressing the public page's button is refused", async () => {
		const s = setup();
		s.emoji.roles = [s.vip.id];
		const page = await Panel.open(
			t.discord,
			s.channel,
			s.owner,
			`ip!emoji ${s.emoji.id}`,
		);
		const replies = await page.press("Let everyone use it", s.member);
		expect(replies.map((r) => t.discord.redact(r.data?.content)))
			.toMatchInlineSnapshot(`
			[
			  "<:error:0> You need the **Manage Expressions** permission to do that.",
			]
		`);
		expect(s.emoji.roles).toEqual([s.vip.id]);
	});

	it("without Manage Expressions for the bot: says so, and has no menu", async () => {
		const s = setup({
			botPermissions:
				ALL_PERMISSIONS &
				~Perm.Administrator &
				~Perm.ManageGuildExpressions,
		});
		const page = await open(s, s.owner);
		expect(page.select("Roles that can use it")).toBeUndefined();
		expect(t.discord.redact(page.text)).toContain(
			"inter·punct needs **Manage Expressions** to change who can use it.",
		);
	});

	it("suggests the server's emojis by name as it's typed", async () => {
		const s = setup();
		t.discord.addEmoji(s.guild, "pogchamp");
		t.discord.addEmoji(s.guild, "sad");
		const start = t.discord.mark();
		t.discord.autocomplete(s.channel, s.owner, "emoji", [
			{ type: 3, name: "emoji", value: ":po", focused: true },
		]);
		const call = await t.discord.waitForCall(
			(c) =>
				c.route === "POST /interactions/:interaction/:token/callback",
			{ after: start },
		);
		expect(
			(call.body.data.choices as { name: string }[]).map((c) => c.name),
		).toEqual([":pog:", ":pogchamp:"]);
	});

	it("the text form opens the same page, publicly", async () => {
		const s = setup();
		expect(await cmd(s.channel, s.owner, `ip!emoji ${s.emoji.id}`))
			.toMatchInlineSnapshot(`
				"<@<user:owner>>, 
				## <:pog:<emoji:pog>> \`:pog:\`
				Everyone can use it.
				-# Members with any of the roles can use it, in messages and reactions. Nobody chosen: everyone can."
			`);
	});

	it("the old commands say where they went, and change nothing", async () => {
		const s = setup();
		const start = t.discord.mark();
		const replies: string[] = [];
		for (const text of [
			`ip!emoji restrict ${s.emoji.id} vip`,
			`ip!emoji unrestrict ${s.emoji.id}`,
			`ip!emoji inspect ${s.emoji.id}`,
		])
			replies.push(await cmd(s.channel, s.member, text));
		expect(replies).toMatchInlineSnapshot(`
			[
			  "<@<user:member>>, \`ip!emoji restrict\` has a new home. Who can use an emoji is in one place now: </emoji:<id>> with the emoji shows its roles, and a role menu there changes them.",
			  "<@<user:member>>, \`ip!emoji unrestrict\` has a new home. Who can use an emoji is in one place now: </emoji:<id>> with the emoji shows its roles, and a role menu there changes them.",
			  "<@<user:member>>, \`ip!emoji inspect\` has a new home. Who can use an emoji is in one place now: </emoji:<id>> with the emoji shows its roles, and a role menu there changes them.",
			]
		`);
		expect(
			t.discord.callsSince(start, (c) => c.route === EMOJI_PATCH),
		).toEqual([]);
	});

	it("an emoji of another server, a missing one, and DMs", async () => {
		const s = setup();
		const dm = t.discord.dmChannelFor(s.member);
		expect([
			await cmd(s.channel, s.owner, "ip!emoji 123456789012345678"),
			await cmd(s.channel, s.owner, "ip!emoji"),
			await cmd(dm, s.member, `ip!emoji ${s.emoji.id}`),
		]).toMatchInlineSnapshot(`
			[
			  "<@<user:owner>>, <:error:0> This needs a custom emoji from this server. Pick it from the emoji menu or use its ID.
			Usage: \`ip!emoji <emoji>\`
			For example: \`ip!emoji :pog:\`
			[Help: emoji](<https://interpunct.info/help/emoji/emoji>)",
			  "<@<user:owner>>, <:error:0> The emoji is missing.
			This needs a custom emoji from this server. Pick it from the emoji menu or use its ID.
			Usage: \`ip!emoji <emoji>\`
			For example: \`ip!emoji :pog:\`
			[Help: emoji](<https://interpunct.info/help/emoji/emoji>)",
			  "<@<user:member>>, <:error:0> You can only use </emoji:<id>> in a server, not in DMs.",
			]
		`);
	});
});
