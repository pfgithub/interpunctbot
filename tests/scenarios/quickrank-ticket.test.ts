// Ranks from a ticket's first message: its rank menu, there when quickrank has ranks, and the
// Rank button older tickets' first messages carry, which offers the presser the ranks they
// may give. The ranks picked go to the ticket's member. Every id they take (the channel, the
// picked roles) is checked again on each press.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { layoutText, rowsOf } from "../harness/layout";
import { quickrankSettings } from "../harness/features/quickrank";
import {
	addTicketCategory,
	pressTicketButton,
} from "../harness/features/tickets";
import {
	Perm,
	type FakeChannel,
	type FakeGuild,
	type FakeMessage,
	type FakeRole,
	type FakeUser,
} from "../../sim/fake-discord";
import { ROUTES } from "../../sim/fake-discord/route-names";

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
		button: FakeMessage;
		customId: string;
	};

	/**
	 * A guild with tickets set up (a category, a CREATETICKET button posted before) and,
	 * unless `ranks` is false, quickrank names for SUB-10 (which provides SUB-15) and SUB-15. `mod` has Manage
	 * Roles, with their highest role between SUB-10 and SUB-15. `verified`: also a rank
	 * Verified with no name, emoji or time (given from the member's message).
	 */
	async function setup(
		opts: { ranks?: boolean; verified?: boolean } = {},
	): Promise<Setup> {
		const guild = t.discord.createGuild();
		const botRole = guild.botRole;
		botRole.position = 100;
		const config = guild.addChannel("config");
		const category = addTicketCategory(guild);
		const sub15 = guild.addRole("SUB-15");
		sub15.position = 20;
		const sub10 = guild.addRole("SUB-10");
		sub10.position = 10;
		const verified = guild.addRole("Verified");
		verified.position = 5;
		const modRole = guild.addRole("mod", Perm.ManageRoles);
		modRole.position = 15;
		const member = guild.addUser("member");
		const mod = guild.addUser("mod", [modRole]);
		const quickrank =
			opts.ranks === false
				? undefined
				: JSON.stringify(
						quickrankSettings({
							named: [
								["sub-10", sub10],
								["sub-15", sub15],
							],
							provides: [[sub10, sub15]],
							bare: opts.verified ? [verified] : [],
						}),
					);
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
			button,
			customId: "#0#CREATETICKET",
		};
	}

	/** The member opens a ticket; its channel and first message. */
	const openTicket = (s: Setup) => pressTicketButton(t.discord, s, s.member);

	const buttonsOf = (m: FakeMessage) =>
		rowsOf(m)[0]!.components.map(
			(c) => `${c.label} ${c.custom_id!.replace(/^#\d+#/, "")}`,
		);

	/**
	 * `user` presses the Rank button that headers of older tickets carry: the
	 * answer (a select of ranks, or an error).
	 */
	async function pressRank(header: FakeMessage, user: FakeUser) {
		// an older ticket's header, in the same ticket channel, with its Rank button
		const old = t.discord.botMessageWith(
			t.discord.channels.get(header.channel_id)!,
			["#0#TICKET_CLOSE", "#1#QUICKRANK_TICKET"],
		);
		const click = t.discord.clickButton(old, user, "#1#QUICKRANK_TICKET");
		const menu = await t.discord.waitForInteractionResponse(click);
		return { ...menu, message: () => t.discord.replyMessage(click) };
	}

	/** `user` picks `roles` in the menu `menu` answered with, in `channel`. */
	async function pick(
		channel: FakeChannel,
		menu: any,
		user: FakeUser,
		roles: string[],
	) {
		// the menu is the ephemeral reply to the Rank button
		const ephemeral = menu.message();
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
			text: r.data ? layoutText(r.data) : undefined,
		});
	}

	const rolesOf = (s: Setup, u: FakeUser) =>
		s.guild.members
			.get(u.id)!
			.roles.map((id) => s.guild.roles.find((r) => r.id === id)!.name)
			.sort();

	/** The rank menu in a ticket's header, if it has one. */
	const rankMenuOf = (m: FakeMessage) => rowsOf(m)[1]?.components[0];

	it("no ranks: the header has no rank menu", async () => {
		const s = await setup({ ranks: false });
		const { header } = await openTicket(s);
		expect(buttonsOf(header)).toEqual(["Close TICKET_CLOSE"]);
		expect(rankMenuOf(header)).toBeUndefined();
	});

	it("the header's rank menu gives the ticket's member the rank", async () => {
		const s = await setup();
		const { channel, header } = await openTicket(s);
		const menu = rankMenuOf(header)!;
		expect(menu.custom_id!.replace(/^#\d+#/, "")).toBe("QUICKRANK_PICK");
		const start = t.discord.mark();
		expect(menu.options!.map((o) => o.label)).toEqual(["SUB-15", "SUB-10"]);
		const ix = t.discord.chooseInSelect(header, s.owner, menu.custom_id!, [
			s.sub10.id,
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		// the channel is told, and the giver gets what was given with Undo, privately
		expect(t.discord.redact(layoutText(r.data))).toBe(
			"Gave <@<user:member>> <@&<role:SUB-15>> and <@&<role:SUB-10>>.\n-# Posted it in the channel.\n[↩️ Undo]",
		);
		const announce = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(t.discord.redact(announce.body.content)).toBe(
			"<@<user:member>> got <@&<role:SUB-15>> and <@&<role:SUB-10>>, from <@<user:owner>>.",
		);
		expect(rolesOf(s, s.member)).toEqual(["SUB-10", "SUB-15"]);
	});

	it("the header's rank menu lists a rank with no name, emoji or time too", async () => {
		const s = await setup({ verified: true });
		const { header } = await openTicket(s);
		expect(rankMenuOf(header)!.options!.map((o) => o.label)).toEqual([
			"SUB-15",
			"SUB-10",
			"Verified",
		]);
	});

	it("the header's rank menu refuses someone who can't give ranks", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		const menu = rankMenuOf(header)!;
		const ix = t.discord.chooseInSelect(header, s.member, menu.custom_id!, [
			s.sub10.id,
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.redact(r.data?.content)).toBe(
			"<:error:0> You need the **Manage Roles** permission or a quickrank role to give ranks.",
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
			                "description": "Also gives SUB-15",
			                "label": "SUB-10",
			                "value": "<role:SUB-10>",
			              },
			            ],
			            "placeholder": "🏅 Give the member a rank",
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
				    "users": [],
				  },
				  "flags": 32832,
				  "text": "Gave <@<user:member>> <@&<role:SUB-15>> and <@&<role:SUB-10>>.
				-# Posted it in the channel.
				[↩️ Undo]",
				  "type": 4,
				}
			`);
		expect(rolesOf(s, s.member)).toEqual(["SUB-10", "SUB-15"]);
		const puts = t.discord.callsSince(
			start,
			(c) => c.route === ROUTES.putRole,
		);
		expect(
			puts.map((put) =>
				t.discord.redact(
					`${put.params.user} ${put.params.role} ${put.auditLogReason}`,
				),
			),
		).toEqual([
			// the rank's role, then the one it provides
			"<user:member> <role:SUB-10> Given by owner (<user:owner>)",
			"<user:member> <role:SUB-15> Given by owner (<user:owner>)",
		]);
	});

	it("a moderator sees only the ranks below their highest role", async () => {
		const s = await setup();
		const { header } = await openTicket(s);
		const menu = await pressRank(header, s.mod);
		expect(
			menu.data.components[0].components[0].options.map(
				(o: { label: string }) => o.label,
			),
		).toEqual(["SUB-10"]);
	});

	it("a moderator whose highest role is below every rank: no ranks to give", async () => {
		const s = await setup();
		const helperRole = s.guild.addRole("helper", Perm.ManageRoles);
		s.guild.updateRole(helperRole, { position: 2 });
		const helper = s.guild.addUser("helper", [helperRole]);
		await t.discord.eventsHandled();
		const { header } = await openTicket(s);
		const menu = await pressRank(header, helper);
		expect(t.discord.redact(menu.data.content)).toBe(
			"<:error:0> There are no ranks you can give.",
		);
	});

	it("an older header's Rank button in a channel that isn't a ticket any more says so", async () => {
		const s = await setup();
		// an older ticket's header, in a channel that is no longer a ticket
		const old = t.discord.botMessageWith(s.config, [
			"#0#TICKET_CLOSE",
			"#1#QUICKRANK_TICKET",
		]);
		const click = t.discord.clickButton(
			old,
			s.owner,
			"#1#QUICKRANK_TICKET",
		);
		const r = await t.discord.waitForInteractionResponse(click);
		expect(t.discord.redact(r.data.content)).toBe(
			"<:error:0> This isn't a ticket any more.",
		);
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
			    "content": "<:error:0> You need the **Manage Roles** permission or a quickrank role to give ranks.",
			    "flags": 64,
			  },
			  "kind": "callback",
			  "type": 4,
			}
		`);
	});
});
