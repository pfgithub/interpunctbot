// The Rank button on a ticket's first message: shown when quickrank has ranks, it offers the
// presser the ranks they may give, and the ranks they pick go to the ticket's member. Every
// id it takes (the channel, the picked roles) is checked again on each press.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import {
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../harness/fake-discord";

const PUT_ROLE = "PUT /guilds/:guild_id/members/:user_id/roles/:role_id";

describe("quickrank: ranks from a ticket header", () => {
	const t = useBot();

	type Setup = {
		guild: FakeGuild;
		owner: FakeUser;
		member: FakeUser;
		mod: FakeUser;
		config: FakeChannel;
		sub10: FakeRole;
		sub15: FakeRole;
		admin: FakeRole;
		button: FakeMessage;
		customId: string;
	};

	/**
	 * A guild with tickets set up (a category, a CREATETICKET button posted before) and, unless `ranks` is
	 * false, quickrank names for SUB-10 (which provides SUB-15) and SUB-15. `mod` has Manage
	 * Roles, with their highest role between SUB-10 and SUB-15. `verified`: also a rank
	 * Verified with no name, emoji or time (given from the member's message).
	 */
	async function setup(
		opts: { ranks?: boolean; verified?: boolean } = {},
	): Promise<Setup> {
		const guild = t.discord.createGuild();
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		botRole.position = 100;
		const config = guild.addChannel("config");
		const category = guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
				{ id: botRole.id, type: 0, allow: Perm.ViewChannel, deny: 0n },
			],
		});
		const admin = guild.addRole("admin", Perm.Administrator);
		admin.position = 50;
		const sub15 = guild.addRole("SUB-15");
		sub15.position = 20;
		const sub10 = guild.addRole("SUB-10");
		sub10.position = 10;
		const verified = guild.addRole("Verified");
		verified.position = 5;
		const modRole = guild.addRole("mod", Perm.ManageRoles);
		modRole.position = 15;
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		const mod = t.discord.makeUser("mod");
		guild.addMember(mod, [modRole]);
		const quickrank =
			opts.ranks === false
				? undefined
				: JSON.stringify({
						byName: {
							"sub-10": { name: "sub-10", role: sub10.id },
							"sub-15": { name: "sub-15", role: sub15.id },
						},
						byTime: [],
						byEmoji: {},
						alsoGives: {
							[sub10.id]: [sub15.id],
							...(opts.verified ? { [verified.id]: [] } : {}),
						},
					});
		await t.bot.query(
			"insert into guilds (id, prefix, ticket, quickrank) values (?, ?, ?, ?)",
			[
				guild.id,
				"ip!",
				JSON.stringify({ category: category.id }),
				quickrank ?? null,
			],
		);
		// the button /ticket posts, posted before
		const button = t.discord.existingMessage(
			config,
			t.discord.botUser,
			"Need help?",
		);
		button.components = [
			{
				type: 1,
				components: [
					{
						type: 2,
						style: 1,
						label: "Ticket",
						custom_id: "#0#CREATETICKET",
					},
				],
			},
		];
		t.discord.deliverGuild(guild);
		return {
			guild,
			owner: guild.owner,
			member,
			mod,
			config,
			sub10,
			sub15,
			admin,
			button,
			customId: "#0#CREATETICKET",
		};
	}

	/** The member opens a ticket; its channel and first message. */
	async function openTicket(s: Setup) {
		const start = t.discord.mark();
		const click = t.discord.clickButton(s.button, s.member, s.customId);
		await t.discord.waitForInteractionResponse(click, { nth: 1 });
		const channel = t.discord.channelNamed(
			s.guild,
			"ticket-" + s.member.id,
		)!;
		await t.discord.waitForBotMessage(channel, { after: start });
		return { channel, header: t.discord.botMessagesIn(channel)[0]! };
	}

	const buttonsOf = (m: FakeMessage) =>
		(m.components as any[])[0].components.map(
			(c: any) => `${c.label} ${c.custom_id.replace(/^#\d+#/, "")}`,
		);

	/**
	 * `user` presses the Rank button that headers of older tickets carry: the
	 * answer (a select of ranks, or an error).
	 */
	async function pressRank(header: FakeMessage, user: FakeUser) {
		const click = t.discord.clickButton(header, user, "QUICKRANK_TICKET");
		return await t.discord.waitForInteractionResponse(click);
	}

	/** `user` picks `roles` in the menu `menu` answered with, in `channel`. */
	async function pick(
		channel: FakeChannel,
		menu: any,
		user: FakeUser,
		roles: string[],
	) {
		const ephemeral = t.discord.existingMessage(
			channel,
			t.discord.botUser,
			menu.data.content,
		);
		ephemeral.components = menu.data.components;
		const select = menu.data.components[0].components[0];
		const ix = t.discord.chooseInSelect(
			ephemeral,
			user,
			select.custom_id,
			roles,
		);
		const r = await t.discord.waitForInteractionResponse(ix);
		return t.discord.redact({
			type: r.type,
			flags: r.data?.flags,
			content: r.data?.content,
			allowed_mentions: r.data?.allowed_mentions,
		});
	}

	const rolesOf = (s: Setup, u: FakeUser) =>
		s.guild.members
			.get(u.id)!
			.roles.map((id) => s.guild.roles.find((r) => r.id === id)!.name)
			.sort();

	/** The rank menu in a ticket's header, if it has one. */
	const rankMenuOf = (m: FakeMessage) =>
		(m.components as any[])[1]?.components[0];

	it("no ranks: the header has no rank menu", async () => {
		const s = await setup({ ranks: false });
		const { header } = await openTicket(s);
		expect(buttonsOf(header)).toEqual(["Close TICKET_CLOSE"]);
		expect(rankMenuOf(header)).toBeUndefined();
	});

	it("the header's rank menu gives the ticket's member the rank", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		const menu = rankMenuOf(header);
		expect(menu.custom_id.replace(/^#\d+#/, "")).toBe("QUICKRANK_PICK");
		expect(menu.options.map((o: any) => o.label)).toEqual([
			"SUB-15",
			"SUB-10",
		]);
		const ix = t.discord.chooseInSelect(header, s.owner, menu.custom_id, [
			s.sub10.id,
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.redact(r.data?.content)).toBe(
			"<@<user:member>>, You were given the roles <@&<role:SUB-15>> and <@&<role:SUB-10>> by <@<user:owner>>",
		);
		expect(rolesOf(s, s.member)).toEqual(["SUB-10", "SUB-15"]);
	});

	it("the header's rank menu lists a rank with no name, emoji or time too", async () => {
		const s = await setup({ verified: true });
		const { header } = await openTicket(s);
		expect(rankMenuOf(header).options.map((o: any) => o.label)).toEqual([
			"SUB-15",
			"SUB-10",
			"Verified",
		]);
	});

	it("the header's rank menu refuses someone who can't give ranks", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		const menu = rankMenuOf(header);
		const ix = t.discord.chooseInSelect(header, s.member, menu.custom_id, [
			s.sub10.id,
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.redact(r.data?.content)).toBe(
			"<:error:0> You need the Manage Roles permission or the quickrank role to give ranks.",
		);
		expect(rolesOf(s, s.member)).toEqual([]);
	});

	it("the owner picks a rank: the ticket's member gets it and what it provides", async () => {
		const s = await setup();
		const { channel, header } = await openTicket(s);
		const menu = await pressRank(header, s.owner);
		expect(t.discord.redact(menu)).toMatchInlineSnapshot(`
			{
			  "data": {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "components": [
			      {
			        "components": [
			          {
			            "custom_id": "#0#QUICKRANK_PICK",
			            "max_values": 2,
			            "options": [
			              {
			                "label": "SUB-15",
			                "value": "<role:SUB-15>",
			              },
			              {
			                "label": "SUB-10",
			                "value": "<role:SUB-10>",
			              },
			            ],
			            "placeholder": "Ranks",
			            "type": 3,
			          },
			        ],
			        "type": 1,
			      },
			    ],
			    "content": "Which ranks should <@<user:member>> get?",
			    "flags": 64,
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
		const start = t.discord.mark();
		expect(await pick(channel, menu, s.owner, [s.sub10.id]))
			.toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [
			      "<user:owner>",
			      "<user:member>",
			    ],
			  },
			  "content": "<@<user:member>>, You were given the roles <@&<role:SUB-15>> and <@&<role:SUB-10>> by <@<user:owner>>",
			  "type": 4,
			}
		`);
		expect(rolesOf(s, s.member)).toEqual(["SUB-10", "SUB-15"]);
		const puts = t.discord.callsSince(start, (c) => c.route === PUT_ROLE);
		expect(
			puts.map((put) =>
				t.discord.redact(
					`${put.params.user_id} ${put.params.role_id} ${put.auditLogReason}`,
				),
			),
		).toEqual([
			// the rank's role, then the one it provides
			"<user:member> <role:SUB-10> Given by <@<user:owner>> (owner)",
			"<user:member> <role:SUB-15> Given by <@<user:owner>> (owner)",
		]);
	});

	it("a moderator sees only the ranks below their highest role", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		const menu = await pressRank(header, s.mod);
		expect(
			menu.data.components[0].components[0].options.map(
				(o: any) => o.label,
			),
		).toEqual(["SUB-10"]);
	});

	it("someone without Manage Roles or the quickrank role is refused", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		expect(t.discord.redact(await pressRank(header, s.member)))
			.toMatchInlineSnapshot(`
			{
			  "data": {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "components": [],
			    "content": "<:error:0> You need the Manage Roles permission or the quickrank role to give ranks.",
			    "flags": 64,
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
	});

	it("forged: a role that isn't a rank is refused, and nothing is given", async () => {
		const s = await setup();
		const { channel, header } = await openTicket(s);
		const menu = await pressRank(header, s.owner);
		const start = t.discord.mark();
		expect(await pick(channel, menu, s.owner, [s.admin.id]))
			.toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			  "content": "<:error:0> One of those ranks can't be given any more.",
			  "flags": 64,
			  "type": 4,
			}
		`);
		// a rank the presser may not give, sent anyway
		expect(await pick(channel, menu, s.mod, [s.sub15.id]))
			.toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			  "content": "<:error:0> One of those ranks can't be given any more.",
			  "flags": 64,
			  "type": 4,
			}
		`);
		// a rank they may give, which provides one they may not
		expect(await pick(channel, menu, s.mod, [s.sub10.id]))
			.toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			  "content": "<:error:0> You can\\'t give that role\\: it isn\\'t below your highest role.

			More info\\: - Permissions: \`/help command:/errors/perm\` — Fixing missing permissions and role order

			> More Info: <https://interpunct.info/errors/theirperms/manage-roles/not-high-enough>",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(
			t.discord.callsSince(start, (c) => c.route === PUT_ROLE),
		).toEqual([]);
		expect(rolesOf(s, s.member)).toEqual([]);
	});

	it("forged: the button or the menu outside a ticket ranks nobody", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		const menu = await pressRank(header, s.owner);
		// the same custom_ids on a message in another channel
		const elsewhere = t.discord.existingMessage(
			s.config,
			t.discord.botUser,
			"x",
		);
		elsewhere.components = header.components;
		const click = t.discord.clickButton(
			elsewhere,
			s.owner,
			"QUICKRANK_TICKET",
		);
		expect(
			t.discord.redact(await t.discord.waitForInteractionResponse(click)),
		).toMatchInlineSnapshot(`
			{
			  "data": {
			    "allowed_mentions": {
			      "parse": [],
			      "roles": [],
			      "users": [],
			    },
			    "components": [],
			    "content": "<:error:0> This isn't a ticket any more.",
			    "flags": 64,
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
		const start = t.discord.mark();
		expect(await pick(s.config, menu, s.owner, [s.sub10.id]))
			.toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			  "content": "<:error:0> This isn't a ticket any more.",
			  "flags": 64,
			  "type": 4,
			}
		`);
		// and this server's role picked in another server's ticket, by its owner
		const other = await setup();
		const theirs = await openTicket(other);
		expect(await pick(theirs.channel, menu, other.owner, [s.sub10.id]))
			.toMatchInlineSnapshot(`
			{
			  "allowed_mentions": {
			    "parse": [],
			    "roles": [],
			    "users": [],
			  },
			  "content": "<:error:0> One of those ranks can't be given any more.",
			  "flags": 64,
			  "type": 4,
			}
		`);
		expect(rolesOf(other, other.member)).toEqual([]);
		expect(
			t.discord.callsSince(start, (c) => c.route === PUT_ROLE),
		).toEqual([]);
	});
});
