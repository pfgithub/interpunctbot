// The text `autodelete` commands: `autodelete` (and `autodelete list`) opens the autodelete
// panel in the channel, who may open it, and the notices of the old `add`, `remove`,
// `restrict` and `bypass`. The panel itself is in autodelete-slash.test.ts; the rules at work
// in autodelete.test.ts.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import { addRuleSteps } from "../harness/autodelete";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeUser,
} from "../harness/fake-discord";
import { lastMessage, panelSession, play } from "../harness/panels";

describe("autodelete (text)", () => {
	const t = useBot();

	function setup(
		opts: {
			botPermissions?: bigint;
			/** the server's prefix, stored before the bot sees the server */
			prefix?: string;
		} = {},
	) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
		});
		const config = guild.addChannel("config");
		const auto = guild.addChannel("auto");
		const channelMods = guild.addRole("channel mods", Perm.ManageChannels);
		const messageMods = guild.addRole("message mods", Perm.ManageMessages);
		const admins = guild.addRole("admins", Perm.ManageGuild);
		const user = (name: string, roles: (typeof admins)[]) => {
			const u = t.discord.makeUser(name);
			guild.addMember(u, roles);
			return u;
		};
		const member = user("member", []);
		const channelMod = user("channel-mod", [channelMods]);
		const admin = user("admin", [admins]);
		const adminMessageMod = user("admin-message-mod", [
			admins,
			messageMods,
		]);
		return {
			guild,
			config,
			auto,
			member,
			channelMod,
			admin,
			adminMessageMod,
			owner: guild.owner,
			async deliver() {
				if (opts.prefix)
					await t.bot.query(
						"insert into guilds (id, prefix) values (?, ?)",
						[guild.id, opts.prefix],
					);
				t.discord.deliverGuild(guild);
				return panelSession(t.discord, guild);
			},
		};
	}

	async function say(
		channel: FakeChannel,
		user: FakeUser,
		text: string,
	): Promise<string> {
		const start = t.discord.mark();
		t.discord.userSends(channel, user, text);
		const reply = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		return t.discord.redact(reply.body.content as string);
	}
	async function storedRules(guildId: string): Promise<unknown[]> {
		const [row] = await t.bot.query<{ autodelete: string | null }>(
			"select autodelete from guilds where id = ?",
			[guildId],
		);
		return row?.autodelete == null
			? []
			: dbJson<{ rules: unknown[] }>(row.autodelete).rules;
	}

	describe("the panel", () => {
		it("`autodelete` and `autodelete list` open it in the channel, and its buttons work", async () => {
			const s = setup();
			const session = await s.deliver();
			await play(session, [
				{ as: "owner", in: "config", send: "ip!autodelete" },
			]);
			expect(lastMessage(session, "config", "owner"))
				.toMatchInlineSnapshot(`
				"inter·punct:
				  @owner,
				  ## 🧹 Autodelete
				  -# No rules yet.
				  [‹ All settings]
				  [➕ Add a rule]"
			`);
			await play(session, [
				...addRuleSteps({ in: ["auto"], after: "5m", which: "chat" }),
			]);
			expect(await storedRules(s.guild.id)).toEqual([
				{
					type: "match",
					channels: [s.auto.id],
					users: [],
					roles: [],
					messages: { type: "textonly" },
					duration: 5 * 60 * 1000,
					id: 1,
				},
			]);
			await play(session, [{ send: "ip!autodelete list" }]);
			expect(lastMessage(session, "config", "owner"))
				.toMatchInlineSnapshot(`
				"inter·punct:
				  @owner,
				  ## 🧹 Autodelete
				  -# 1 rule
				  #auto · after 5 minutes
				  -# Chat (messages without a link, a file or an embed)
				  [‹ All settings]
				  [Edit]
				  [➕ Add a rule]"
			`);
		});

		it("someone who may not open it can't use its buttons either", async () => {
			const s = setup();
			const session = await s.deliver();
			await play(session, [
				{ as: "owner", in: "config", send: "ip!autodelete" },
				{ as: "member", click: "Add a rule" },
			]);
			expect(lastMessage(session, "config", "member"))
				.toMatchInlineSnapshot(`
				"inter·punct (only member, member used a component):
				  :error: You need the **Manage Server** permission to do that."
			`);
			expect(lastMessage(session, "config", "owner")).toContain(
				"No rules yet.",
			);
		});

		it("needs Manage Server and Manage Messages", async () => {
			const s = setup();
			await s.deliver();
			expect(
				await say(s.config, s.admin, "ip!autodelete"),
			).toMatchInlineSnapshot(
				`"<@<user:admin>>, <:error:0> You need the **Manage Messages** permission to use \`ip!autodelete\`."`,
			);
			expect(
				await say(s.config, s.channelMod, "ip!autodelete list"),
			).toMatchInlineSnapshot(
				`"<@<user:channel-mod>>, <:error:0> You need the **Manage Server** permission to use \`ip!autodelete list\`."`,
			);
			expect(await say(s.config, s.member, "ip!autodelete")).toContain(
				"You need the **Manage Server** permission",
			);
			const start = t.discord.mark();
			t.discord.userSends(s.config, s.adminMessageMod, "ip!autodelete");
			const panel = await t.discord.waitForBotMessage(s.config, {
				after: start,
			});
			expect(JSON.stringify(panel.body.components)).toContain(
				"## 🧹 Autodelete",
			);
		});

		it("opens for a server where inter·punct can't delete anywhere", async () => {
			const s = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			const session = await s.deliver();
			await play(session, [
				{ as: "owner", in: "config", send: "ip!autodelete" },
			]);
			expect(lastMessage(session, "config", "owner")).toContain(
				"No rules yet.",
			);
		});
	});

	it("the old `add` and `remove` say where rules are set up now, with the server's prefix", async () => {
		const s = setup({ prefix: "!" });
		await s.deliver();
		expect(
			await say(
				s.config,
				s.owner,
				`!autodelete add 1s channel <#${s.auto.id}>`,
			),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, \`!autodelete add\` has a new home. Autodelete rules are set up in one place now: \`/autodelete\` (or \`autodelete\`), then **Add a rule**, or **Edit** on a rule to change or remove it."`,
		);
		expect(
			await say(s.config, s.owner, "!autodelete remove 1"),
		).toMatchInlineSnapshot(
			`"<@<user:owner>>, \`!autodelete remove\` has a new home. Autodelete rules are set up in one place now: \`/autodelete\` (or \`autodelete\`), then **Add a rule**, or **Edit** on a rule to change or remove it."`,
		);
		expect(await storedRules(s.guild.id)).toEqual([]);
	});

	it("restrict and bypass were never finished: a notice says what to use instead", async () => {
		const s = setup();
		await s.deliver();
		expect(await say(s.config, s.owner, "ip!autodelete restrict 1 @muted"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> The command \`ip!autodelete restrict\` has been removed.

			It was never finished. To delete the messages of members with a role, add a role rule in the \`autodelete\` panel.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>"
		`);
		expect(await say(s.config, s.owner, "ip!autodelete bypass 1 @muted"))
			.toMatchInlineSnapshot(`
			"<@<user:owner>>, <:error:0> The command \`ip!autodelete bypass\` has been removed.

			It was never finished. Members with Manage Messages in a channel can keep a message by putting \`{{DoNotDelete}}\` in it.	
			> Join the support server to complain if this removal affects you: <https://interpunct.info/support>"
		`);
	});
});
