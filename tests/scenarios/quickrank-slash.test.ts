// /rank and /quickrank: every subcommand as a slash command, its answers, errors and
// permission checks, and the settings it stores (the same as the text commands', in
// quickrank.test.ts).

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { Perm, type FakeUser } from "../harness/fake-discord";

const PATCH_MEMBER = "PATCH /guilds/:guild_id/members/:user_id";

const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
const group = (name: string, options: unknown[]) => ({
	type: 2,
	name,
	options,
});
const str = (name: string, value: string) => ({ type: 3, name, value });
const userOpt = (name: string, value: string) => ({ type: 6, name, value });
const roleOpt = (name: string, value: string) => ({ type: 8, name, value });

describe("/rank and /quickrank", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const channel = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const sub15 = guild.addRole("SUB-15");
		const sub10 = guild.addRole("SUB-10");
		guild.roles.find((r) => r.name === "inter·punct")!.position = 100;
		t.discord.deliverGuild(guild);
		return { guild, channel, member, owner: guild.owner, sub10, sub15 };
	}
	type S = ReturnType<typeof setup>;

	async function run(
		s: S,
		user: FakeUser,
		name: string,
		options: unknown[],
	): Promise<string> {
		const ix = t.discord.slashCommand(s.channel, user, name, options);
		const r = await t.discord.waitForInteractionResponse(ix);
		const followup = await t.discord
			.waitForInteractionResponse(ix, { nth: 1, timeout: 300 })
			.catch(() => undefined);
		const last = followup ?? r;
		return t.discord.redact(
			`[${r.type}${r.data?.flags ? " flags " + r.data.flags : ""}] ` +
				(last.data?.content ?? last.content ?? "") +
				(last.data?.allowed_mentions || last.allowed_mentions
					? " | pings " +
						JSON.stringify(
							last.data?.allowed_mentions ??
								last.allowed_mentions,
						)
					: ""),
		);
	}
	const quickrank = (s: S, user: FakeUser, options: unknown[]) =>
		run(s, user, "quickrank", options);

	async function stored(s: S) {
		const rows = await t.bot.query<{ quickrank: string }>(
			"select quickrank from guilds where id = ?",
			[s.guild.id],
		);
		return t.discord.redact(JSON.stringify(dbJson(rows[0]?.quickrank)));
	}

	it("add named, add reaction, set role, list, remove", async () => {
		const s = setup();
		const emoji = t.discord.addEmoji(s.guild, "sub10");
		const verifiers = s.guild.addRole("verifiers");
		const replies = [
			await quickrank(s, s.owner, [
				group("add", [
					sub("named", [
						str("name", "gold pot"),
						roleOpt("role", s.sub10.id),
					]),
				]),
			]),
			await quickrank(s, s.owner, [
				group("add", [
					sub("reaction", [
						str("reaction", `<:sub10:${emoji.id}>`),
						roleOpt("role", s.sub10.id),
					]),
				]),
			]),
			await quickrank(s, s.owner, [
				group("set", [sub("role", [roleOpt("role", verifiers.id)])]),
			]),
			await quickrank(s, s.owner, [sub("list")]),
		];
		expect(replies).toMatchInlineSnapshot(`
			[
			  "[4] <:success:<id>> Done! | pings {"parse":[],"users":[],"roles":[]}",
			  "[4] <:success:<id>> Done! | pings {"parse":[],"users":[],"roles":[]}",
			  "[4] <:success:<id>> Quickrank role set to <@&<role:verifiers>>! Members with the <@&<role:verifiers>> role can give any user these roles with quickrank: <@&<role:SUB-10>> | pings {"parse":[],"users":[],"roles":[]}",
			  "[4] Users with permission to manage roles or users with the role <@&<role:verifiers>> are allowed to use quickrank
			- <@&<role:SUB-10>>: react with <:sub10:<emoji:sub10>>✅ or use the command \`/rank who:@user ranks:gold pot\`. | pings {"parse":[],"users":[],"roles":[]}",
			]
		`);
		expect(await stored(s)).toMatchInlineSnapshot(
			`"{"nameAlias":{"gold pot":{"name":"gold pot","role":"<role:SUB-10>"}},"timeAlias":[],"emojiAlias":{"<emoji:sub10>":{"role":"<role:SUB-10>"}},"providesAlias":{},"managerRole":"<role:verifiers>"}"`,
		);
		expect(
			await quickrank(s, s.owner, [
				sub("remove", [roleOpt("role", s.sub10.id)]),
			]),
		).toMatchInlineSnapshot(
			`"[4] <:success:<id>> ok. (gone @SUB-10) (removed 2 roles.) | pings {"parse":[],"users":[],"roles":[]}"`,
		);
	});

	it("/quickrank add provides", async () => {
		const s = setup();
		expect(
			await quickrank(s, s.owner, [
				group("add", [
					sub("provides", [
						roleOpt("role1", s.sub10.id),
						roleOpt("role2", s.sub15.id),
					]),
				]),
			]),
		).toMatchInlineSnapshot(
			`"[4] <:success:<id>> done | pings {"parse":[],"users":[],"roles":[]}"`,
		);
		expect(await stored(s)).toMatchInlineSnapshot(
			`"{"nameAlias":{},"timeAlias":[],"emojiAlias":{},"providesAlias":{"<role:SUB-10>":[{"role":"<role:SUB-15>"}]}}"`,
		);
	});

	it("/rank gives the roles and announces it", async () => {
		const s = setup();
		await quickrank(s, s.owner, [
			group("add", [
				sub("named", [
					str("name", "sub-10"),
					roleOpt("role", s.sub10.id),
				]),
			]),
		]);
		const start = t.discord.mark();
		// as the old slash bridge answered: ✓ privately, then the text form's announcement
		// in the channel
		expect(
			await run(s, s.owner, "rank", [
				userOpt("who", s.member.id),
				str("ranks", "sub-10"),
			]),
		).toMatchInlineSnapshot(
			`"[4 flags 64] ✓ | pings {"parse":[],"users":[],"roles":[]}"`,
		);
		const announce = await t.discord.waitForBotMessage(s.channel, {
			after: start,
		});
		expect(
			t.discord.redact(
				announce.body.content +
					" | pings " +
					JSON.stringify(announce.body.allowed_mentions),
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>,  <@<user:member>>, You were given the role <@&<role:SUB-10>> by <@<user:owner>> | pings {"parse":[],"users":["<user:owner>","<user:member>"],"roles":[]}"`,
		);
		const patch = t.discord.callsSince(
			start,
			(c) => c.route === PATCH_MEMBER,
		);
		expect(patch).toHaveLength(1);
		expect(
			t.discord.redact(String(patch[0].auditLogReason)),
		).toMatchInlineSnapshot(`"Given by <@<user:owner>> (owner)"`);
		expect(s.guild.members.get(s.member.id)!.roles).toEqual([s.sub10.id]);
	});

	it("errors and permissions", async () => {
		const s = setup();
		const admin = t.discord.makeUser("admin");
		const managers = s.guild.addRole("server managers", Perm.ManageGuild);
		s.guild.addMember(admin, [managers]);
		await quickrank(s, s.owner, [
			group("add", [
				sub("named", [
					str("name", "sub-10"),
					roleOpt("role", s.sub10.id),
				]),
			]),
		]);
		const replies = [
			await quickrank(s, s.member, [sub("list")]),
			await quickrank(s, admin, [
				group("add", [
					sub("named", [
						str("name", "x"),
						roleOpt("role", s.sub10.id),
					]),
				]),
			]),
			await quickrank(s, s.owner, [
				group("add", [
					sub("named", [
						str("name", "a,b"),
						roleOpt("role", s.sub10.id),
					]),
				]),
			]),
			await quickrank(s, s.owner, [
				group("add", [
					sub("reaction", [
						str("reaction", "🙂"),
						roleOpt("role", s.sub10.id),
					]),
				]),
			]),
			await run(s, s.member, "rank", [
				userOpt("who", s.owner.id),
				str("ranks", "sub-10"),
			]),
			await run(s, s.owner, "rank", [
				userOpt("who", s.member.id),
				str("ranks", "nonsense"),
			]),
		];
		expect(replies).toMatchInlineSnapshot(`
			[
			  "[4 flags 64] <:error:<id>> You need permisison to \`Manage Server\` to use this command | pings {"parse":[],"users":[],"roles":[]}",
			  "[4 flags 64] <:error:<id>> You need the Manage Roles permission to use this command.

			More info\\: - Permissions: \`/help command:/errors/perm\` — Fixing missing permissions and role order

			> More Info: <https://interpunct.info/errors/perm/manage-roles> | pings {"parse":[],"users":[],"roles":[]}",
			  "[4 flags 64] <:error:<id>> Rank names can\\'t contain commas\\: \`/rank\` uses commas to separate names.

			More info\\: - Quickrank: \`/help command:quickrank\` — Let moderators give ranks with one command or a reaction.

			> More Info: <https://interpunct.info/errors/quickrank/name/comma-not-allowed> | pings {"parse":[],"users":[],"roles":[]}",
			  "[4 flags 64] <:error:<id>> Usage: \`/quickrank add reaction reaction:<emoji> role:<role>\`
			I need a custom emoji from this server he​re. Pick it from the emoji menu or use its ID.

			More info\\: - Emojis: \`/help command:/arg/emoji\` — Give one of this server\\'s custom emojis.
			> Command Help: <https://interpunct.info/help/quickrank/reaction>
			> Error Details: <https://interpunct.info/arg/emoji/not-found> | pings {"parse":[],"users":[],"roles":[]}",
			  "[4 flags 64] <:error:<id>> You need the Manage Roles permission to use this command.

			More info\\: - Permissions: \`/help command:/errors/perm\` — Fixing missing permissions and role order

			> More Info: <https://interpunct.info/errors/perm/manage-roles> | pings {"parse":[],"users":[],"roles":[]}",
			  "[4 flags 64] <:error:<id>> I don\\'t know that rank. See the rank names with \`/quickrank list\`.

			More info\\: - Quickrank: \`/help command:quickrank\` — Let moderators give ranks with one command or a reaction.

			> More Info: <https://interpunct.info/errors/quickrank/invalid-role> | pings {"parse":[],"users":[],"roles":[]}",
			]
		`);
	});
});
