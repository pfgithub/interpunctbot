// /autodelete: adding, listing and removing rules with slash commands, who may, and the
// rules they store (the same JSON the text commands and the autodelete handler read).
// More of /autodelete is in slash-commands.test.ts; the rules at work in autodelete.test.ts.

import { describe, expect, it } from "vitest";
import { dbJson, useBot } from "../harness/bot";
import {
	ALL_PERMISSIONS,
	Perm,
	type FakeChannel,
	type FakeMessage,
	type FakeUser,
} from "../harness/fake-discord";

const DELETE_ROUTE = "DELETE /channels/:channel_id/messages/:message_id";
const EPHEMERAL = 1 << 6;
/** a guild whose autodelete limit is 1 (seeded) */
const LIMITED = "300000000000000001";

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
const chan = (name: string, value: string) => ({ type: 7, name, value });
const roleOpt = (name: string, value: string) => ({ type: 8, name, value });
const add = (kind: string, options: unknown[]) => [
	group("add", [sub(kind, options)]),
];

describe("/autodelete", () => {
	const t = useBot({
		beforeStart: async (query) => {
			await query(
				"insert into guilds (id, prefix, autodelete_limit) values (?, 'ip!', 1)",
				[LIMITED],
			);
		},
	});

	function setup(
		opts: {
			botPermissions?: bigint;
			id?: string;
			/** overwrites denying the bot Manage Messages in #general / #auto */
			denyBotIn?: ("general" | "auto")[];
		} = {},
	) {
		const guild = t.discord.createGuild({
			botPermissions: opts.botPermissions,
			id: opts.id,
		});
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		const deny = (name: "general" | "auto") =>
			opts.denyBotIn?.includes(name)
				? [
						{
							id: botRole.id,
							type: 0 as const,
							allow: 0n,
							deny: Perm.ManageMessages,
						},
					]
				: [];
		const general = guild.addChannel("general", {
			overwrites: deny("general"),
		});
		const auto = guild.addChannel("auto", { overwrites: deny("auto") });
		const managers = guild.addRole("bot managers");
		const mods = guild.addRole("mods", Perm.ManageMessages);
		const muted = guild.addRole("muted");
		const member = t.discord.makeUser("member");
		guild.addMember(member, [muted]);
		const manager = t.discord.makeUser("manager");
		guild.addMember(manager, [managers]);
		const managerMod = t.discord.makeUser("manager-mod");
		guild.addMember(managerMod, [managers, mods]);
		const mod = t.discord.makeUser("mod");
		guild.addMember(mod, [mods]);
		t.discord.deliverGuild(guild);
		return {
			guild,
			general,
			auto,
			managers,
			muted,
			member,
			manager,
			managerMod,
			mod,
			owner: guild.owner,
		};
	}
	type S = ReturnType<typeof setup>;

	async function run(
		channel: FakeChannel,
		user: FakeUser,
		options: unknown[],
	): Promise<any> {
		const ix = t.discord.slashCommand(channel, user, "autodelete", options);
		return await t.discord.waitForInteractionResponse(ix);
	}
	/** The reply's text, ids replaced by names. */
	async function says(
		channel: FakeChannel,
		user: FakeUser,
		options: unknown[],
	): Promise<string> {
		return t.discord.redact(
			(await run(channel, user, options)).data.content,
		);
	}
	async function setManagerRole(s: S) {
		const start = t.discord.mark();
		t.discord.userSends(
			s.general,
			s.owner,
			`ip!set managebotrole <@&${s.managers.id}>`,
		);
		await t.discord.waitForBotMessage(s.general, { after: start });
	}
	async function storedRules(guildId: string): Promise<unknown[]> {
		const [row] = await t.bot.query<{ autodelete: string }>(
			"select autodelete from guilds where id = ?",
			[guildId],
		);
		return dbJson<{ rules: unknown[] }>(row.autodelete).rules;
	}
	async function waitForDelete(msg: FakeMessage) {
		await t.discord.waitForCall(
			(c) => c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			{ timeout: 5000 },
		);
	}
	async function expectNotDeleted(msg: FakeMessage, waitMs: number) {
		await new Promise((r) => setTimeout(r, waitMs));
		expect(
			t.discord.calls.filter(
				(c) =>
					c.route === DELETE_ROUTE && c.params.message_id === msg.id,
			),
		).toEqual([]);
	}

	it("registers /autodelete with these options", async () => {
		await t.bot.waitForOutput(/Slash commands up to date!/);
		const posted = t.discord.calls.find(
			(c) =>
				c.route === "POST /applications/:app/commands" &&
				c.body.name === "autodelete",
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

	describe("add: each kind stores the rule the text command stores", () => {
		it("role", async () => {
			const s = setup();
			expect(
				await says(
					s.general,
					s.owner,
					add("role", [
						roleOpt("role", s.muted.id),
						str("time", "1s"),
					]),
				),
			).toMatchInlineSnapshot(`
				"These types of messages will be automatically deleted after 1 second.
				> To remove this rule, \`ip!autodelete remove 1\`"
			`);
			expect(await storedRules(s.guild.id)).toEqual([
				{ type: "role", role: s.muted.id, duration: 1000, id: 1 },
			]);
			const fromMuted = t.discord.userSends(s.auto, s.member, "hi");
			const fromOwner = t.discord.userSends(s.auto, s.owner, "hi");
			await waitForDelete(fromMuted);
			await expectNotDeleted(fromOwner, 500);
		});

		it("user", async () => {
			const s = setup();
			expect(
				await says(
					s.general,
					s.owner,
					add("user", [userOpt("user", s.mod.id), str("time", "2h")]),
				),
			).toContain("deleted after 2 hours.");
			expect(await storedRules(s.guild.id)).toEqual([
				{ type: "user", user: s.mod.id, duration: 7200000, id: 1 },
			]);
		});

		it("textonly", async () => {
			const s = setup();
			expect(
				await says(
					s.general,
					s.owner,
					add("textonly", [
						chan("channel", s.auto.id),
						str("time", "1s"),
					]),
				),
			).toContain("deleted after 1 second.");
			expect(await storedRules(s.guild.id)).toEqual([
				{ type: "textonly", channel: s.auto.id, duration: 1000, id: 1 },
			]);
			const text = t.discord.userSends(s.auto, s.member, "chatting");
			const link = t.discord.userSends(
				s.auto,
				s.member,
				"see https://example.com",
			);
			await waitForDelete(text);
			await expectNotDeleted(link, 300);
		});

		it("prefix and channel", async () => {
			const s = setup();
			await run(
				s.general,
				s.owner,
				add("prefix", [str("prefix", "!!"), str("time", "1 day")]),
			);
			await run(
				s.general,
				s.owner,
				add("channel", [chan("channel", s.auto.id), str("time", "5m")]),
			);
			expect(await storedRules(s.guild.id)).toEqual([
				{ type: "prefix", prefix: "!!", duration: 86400000, id: 1 },
				{
					type: "channel",
					channel: s.auto.id,
					duration: 300000,
					id: 2,
				},
			]);
		});

		it("the text command's rules show in /autodelete list and can be removed", async () => {
			const s = setup();
			const start = t.discord.mark();
			t.discord.userSends(
				s.general,
				s.owner,
				`ip!autodelete add 1s user <@${s.mod.id}>`,
			);
			await t.discord.waitForBotMessage(s.general, { after: start });
			expect(await says(s.general, s.owner, [sub("list")]))
				.toMatchInlineSnapshot(`
					"Autodelete Rules:
					(Remove with /autodelete remove)
					1 - Remove messages from user <@<user:mod>> after 1 second"
				`);
			expect(
				await says(s.general, s.owner, [
					sub("remove", [str("rule", "1")]),
				]),
			).toBe("✓ Removed rule");
			expect(await storedRules(s.guild.id)).toEqual([]);
		});
	});

	it("add: refuses past the server's autodelete limit", async () => {
		const s = setup({ id: LIMITED });
		const time = str("time", "1s");
		await run(
			s.general,
			s.owner,
			add("prefix", [str("prefix", "a"), time]),
		);
		const r = await run(
			s.general,
			s.owner,
			add("prefix", [str("prefix", "b"), time]),
		);
		expect(r.data.flags).toBe(EPHEMERAL);
		expect(t.discord.redact(r.data.content)).toMatchInlineSnapshot(`
			"× Error: This server has reached its autodelete limit (1).
			> To increase this limit, ask on the support server
			> Make sure to include your server id which is \`<guild:test guild>\`
			> https://discord.gg/fYFZCaG25k"
		`);
		expect(await storedRules(s.guild.id)).toHaveLength(1);
	});

	describe("who may", () => {
		const addPrefix = add("prefix", [
			str("prefix", "!!"),
			str("time", "1s"),
		]);

		it("add: Manage Server, or the manage-bot role, and also Manage Messages", async () => {
			const s = setup();
			expect(
				await says(s.general, s.mod, addPrefix),
			).toMatchInlineSnapshot(
				`"× Error: You need permisison to \`Manage Server\` to use this command"`,
			);
			await setManagerRole(s);
			expect(
				await says(s.general, s.mod, addPrefix),
			).toMatchInlineSnapshot(
				`"× Error: You need permisison to \`Manage Server\` or the role @bot managers to use this command"`,
			);
			expect(
				await says(s.general, s.manager, addPrefix),
			).toMatchInlineSnapshot(
				`"× Error: You need permisison to \`Manage Messages\` to use this command"`,
			);
			expect(await says(s.general, s.managerMod, addPrefix)).toContain(
				"These types of messages will be automatically deleted",
			);
		});

		it("list and remove: Manage Server or the manage-bot role", async () => {
			const s = setup();
			await run(s.general, s.owner, addPrefix);
			const list = [sub("list")];
			const remove = [sub("remove", [str("rule", "1")])];
			expect(await says(s.general, s.mod, list)).toMatchInlineSnapshot(
				`"× Error: You need permisison to \`Manage Server\` to use this command"`,
			);
			expect(await says(s.general, s.mod, remove)).toMatchInlineSnapshot(
				`"× Error: You need permisison to \`Manage Server\` to use this command"`,
			);
			await setManagerRole(s);
			expect(await says(s.general, s.manager, list)).toContain(
				"1 - Remove messages starting with !!",
			);
			expect(await says(s.general, s.manager, remove)).toBe(
				"✓ Removed rule",
			);
		});

		it("add prefix/role/user: the bot needs Manage Messages in the server, not in this channel", async () => {
			const lacking = setup({
				botPermissions:
					ALL_PERMISSIONS &
					~Perm.Administrator &
					~Perm.ManageMessages,
			});
			expect(
				await says(lacking.general, lacking.owner, addPrefix),
			).toMatchInlineSnapshot(
				`"× Error: <@<user:bot>> needs permisison to \`Manage Messages\` to use this command."`,
			);
			for (const options of [
				add("role", [
					roleOpt("role", lacking.muted.id),
					str("time", "1s"),
				]),
				add("user", [
					userOpt("user", lacking.mod.id),
					str("time", "1s"),
				]),
			])
				expect(
					await says(lacking.general, lacking.owner, options),
				).toContain(
					"needs permisison to `Manage Messages` to use this command.",
				);

			const deniedHere = setup({ denyBotIn: ["general"] });
			expect(
				await says(deniedHere.general, deniedHere.owner, addPrefix),
			).toContain(
				"These types of messages will be automatically deleted",
			);
		});

		it("add channel/textonly: the bot needs Manage Messages in the channel given", async () => {
			const s = setup({ denyBotIn: ["auto"] });
			for (const kind of ["channel", "textonly"])
				expect(
					await says(
						s.general,
						s.owner,
						add(kind, [
							chan("channel", s.auto.id),
							str("time", "1s"),
						]),
					),
				).toMatchInlineSnapshot(
					`"× Error: <@<user:bot>> needs permission to \`Manage Messages\` in <#<channel:auto>> to use this command."`,
				);
			expect(
				await says(
					s.auto,
					s.owner,
					add("channel", [
						chan("channel", s.general.id),
						str("time", "1s"),
					]),
				),
			).toContain(
				"These types of messages will be automatically deleted",
			);
		});

		it("the permissions are checked before the arguments", async () => {
			const s = setup();
			const soon = add("prefix", [
				str("prefix", "!!"),
				str("time", "soon"),
			]);
			expect(await says(s.general, s.member, soon)).toBe(
				"× Error: You need permisison to `Manage Server` to use this command",
			);
			expect(await says(s.general, s.owner, soon)).toBe(
				"× Error: error in argument [missing number]: missing number",
			);
		});
	});

	it("add: suggests durations while the time is typed", async () => {
		const s = setup();
		const ix = t.discord.autocomplete(s.general, s.owner, "autodelete", [
			group("add", [
				sub("prefix", [
					str("prefix", "!!"),
					{ type: 3, name: "time", value: "1h 2", focused: true },
				]),
			]),
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.data.choices.map((c: { value: string }) => c.value)).toEqual([
			"1h ",
			"1h 2sec",
			"1h 2min",
			"1h 2hr",
		]);
	});

	describe("remove", () => {
		it("a rule that isn't a number", async () => {
			const s = setup();
			expect(
				await says(s.general, s.owner, [
					sub("remove", [str("rule", "the first one")]),
				]),
			).toBe(
				"× Error: error in argument [no rule specified]: no rule specified",
			);
			// the number at the start of a suggestion is the rule
			await run(
				s.general,
				s.owner,
				add("prefix", [str("prefix", "!!"), str("time", "1s")]),
			);
			expect(
				await says(s.general, s.owner, [
					sub("remove", [str("rule", "1 - prefix after 1 second")]),
				]),
			).toBe("✓ Removed rule");
		});

		async function suggest(
			channel: FakeChannel,
			user: FakeUser,
			typed: string,
		): Promise<string[] | undefined> {
			const ix = {
				...(t.discord as any).interactionBase(4, channel, user),
				data: {
					id: "1",
					name: "autodelete",
					type: 1,
					options: [
						sub("remove", [
							{
								type: 3,
								name: "rule",
								value: typed,
								focused: true,
							},
						]),
					],
				},
			};
			t.discord.dispatch("INTERACTION_CREATE", ix);
			const r = await t.discord.waitForInteractionResponse(ix, {
				timeout: 3000,
			});
			return r.data.choices.map((c: { name: string; value: string }) => {
				expect(c.value).toBe(c.name);
				return t.discord.redact(c.name);
			});
		}

		it("suggestions: every rule, or those whose number starts with what's typed", async () => {
			const s = setup();
			const kinds = [
				add("channel", [chan("channel", s.auto.id), str("time", "1s")]),
				add("prefix", [str("prefix", "!!"), str("time", "1 month")]),
				add("role", [roleOpt("role", s.muted.id), str("time", "1h")]),
				add("user", [userOpt("user", s.mod.id), str("time", "1h")]),
				add("textonly", [
					chan("channel", s.general.id),
					str("time", "10s"),
				]),
			];
			for (let i = 0; i < 2; i++)
				for (const options of kinds)
					await run(s.general, s.owner, options);
			expect(await suggest(s.general, s.owner, ""))
				.toMatchInlineSnapshot(`
				[
				  "1 - #auto after 1 second",
				  "2 - prefix after 1 month, 10 hours, 29 minutes",
				  "3 - role after 1 hour",
				  "4 - user after 1 hour",
				  "5 - textonly after 10 seconds",
				  "6 - #auto after 1 second",
				  "7 - prefix after 1 month, 10 hours, 29 minutes",
				  "8 - role after 1 hour",
				  "9 - user after 1 hour",
				  "10 - textonly after 10 seconds",
				]
			`);
			expect(await suggest(s.general, s.owner, "1")).toEqual([
				"1 - #auto after 1 second",
				"10 - textonly after 10 seconds",
			]);
		});

		it("suggestions only for those who may remove rules", async () => {
			const s = setup();
			await run(
				s.general,
				s.owner,
				add("prefix", [str("prefix", "secret"), str("time", "1s")]),
			);
			expect(await suggest(s.general, s.member, "")).toEqual([]);
			await setManagerRole(s);
			expect(await suggest(s.general, s.manager, "")).toEqual([
				"1 - prefix after 1 second",
			]);
		});
	});
});
