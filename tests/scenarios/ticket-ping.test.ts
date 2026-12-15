import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import { Perm, type FakeGuild } from "../harness/fake-discord";
import {
	addTicketCategory,
	pressTicketButton,
	setUpTickets,
} from "../harness/tickets";

// The ticket ping (the /ticket panel's Staff): sent once, when the ticket's creator sends their first
// message. Configs are seeded the way the old bot stored them (no stored mentions), in the
// shapes guilds.ticket.ping can have: a role, a user, several roles and users with text,
// and @everyone. Such a text pings the users it mentions and the roles anyone may mention
// (ROLE and ROLE2 here), never @everyone, @here or another role (SECRET). The panel then
// sets up the category and posts the button.
const ROLE = "910000000000000011";
const ROLE2 = "910000000000000012";
const SECRET = "910000000000000014";
const STAFF = "910000000000000013";
const GUILD_HIDDEN_TRANSCRIPTS = "910000000000000021";
const TRANSCRIPTS_HIDDEN = "910000000000000022";

const cases: {
	name: string;
	guild: string;
	ping: string;
	allowed: { parse: string[]; users: string[]; roles: string[] };
}[] = [
	{
		name: "a role",
		guild: "910000000000000001",
		ping: `<@&${ROLE}>`,
		allowed: { parse: [], users: [], roles: [ROLE] },
	},
	{
		name: "a user",
		guild: "910000000000000002",
		ping: `<@${STAFF}>`,
		allowed: { parse: [], users: [STAFF], roles: [] },
	},
	{
		name: "two roles, a user and text",
		guild: "910000000000000003",
		ping: `<@${STAFF}> <@&${ROLE}> <@&${ROLE2}> new ticket`,
		allowed: { parse: [], users: [STAFF], roles: [ROLE, ROLE2] },
	},
	{
		name: "a role inside text",
		guild: "910000000000000004",
		ping: `Hey<@&${ROLE}>s, come look at this ticket!`,
		allowed: { parse: [], users: [], roles: [ROLE] },
	},
	{
		name: "nobody, for @everyone",
		guild: "910000000000000005",
		ping: "@everyone",
		allowed: { parse: [], users: [], roles: [] },
	},
	{
		name: "the mentionable role, not the other",
		guild: "910000000000000006",
		ping: `<@&${ROLE}> <@&${SECRET}>`,
		allowed: { parse: [], users: [], roles: [ROLE] },
	},
];

/** The guild's roles the old pings mention: ROLE and ROLE2 mentionable, SECRET not. */
function addPingedRoles(guild: FakeGuild): void {
	for (const [id, mentionable] of [
		[ROLE, true],
		[ROLE2, true],
		[SECRET, false],
	] as const)
		guild.roles.push({
			id,
			name: "role " + id.slice(-2),
			permissions: 0n,
			position: guild.roles.length,
			mentionable,
		});
}

describe("tickets: the staff ping after the creator's first message", () => {
	const t = useBot({
		async beforeStart(query) {
			for (const c of cases) {
				await query(
					"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
					[c.guild, JSON.stringify({ ping: c.ping })],
				);
			}
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD_HIDDEN_TRANSCRIPTS,
					JSON.stringify({
						ping: `<@&${ROLE}>`,
						transcripts: TRANSCRIPTS_HIDDEN,
					}),
				],
			);
		},
	});

	for (const c of cases) {
		it(`pings ${c.name} (config stored by the old bot)`, async () => {
			t.discord.allowPings(); // the ping is the point
			const guild = t.discord.createGuild({ id: c.guild });
			const config = guild.addChannel("config");
			addPingedRoles(guild);
			const category = addTicketCategory(guild);
			const member = t.discord.createUser("member");
			guild.addMember(member);
			t.discord.deliverGuild(guild);
			const posted = await setUpTickets(
				t.discord,
				config,
				guild.owner,
				category,
			);

			// open the ticket; nothing pings yet
			const opened = await pressTicketButton(t.discord, posted, member);
			const channel = opened.channel;
			let start = opened.start;
			// opening doesn't send the ping
			expect(
				t.discord.callsSince(
					start,
					(c2) =>
						c2.route === "POST /channels/:channel/messages" &&
						c2.body?.content === c.ping,
				),
			).toEqual([]);

			// the creator's first message: the ping, notifying exactly what it mentions
			start = t.discord.mark();
			t.discord.userSends(channel, member, "hello, I need help");
			const ping = await t.discord.waitForBotMessage(channel, {
				after: start,
			});
			expect(ping.body.content).toBe(c.ping);
			expect(ping.body.allowed_mentions).toEqual(c.allowed);

			// later messages don't ping again
			const later = t.discord.mark();
			t.discord.userSends(channel, member, "hello?");
			await t.discord.barrier(channel);
			expect(
				t.discord.callsSince(later, (c2) => c2.method !== "GET"),
			).toEqual([]);
		});
	}

	it("still pings when the transcripts channel can't be posted to", async () => {
		t.discord.allowPings();
		const guild = t.discord.createGuild({ id: GUILD_HIDDEN_TRANSCRIPTS });
		const config = guild.addChannel("config");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		addPingedRoles(guild);
		const category = addTicketCategory(guild);
		guild.addChannel("transcripts", {
			id: TRANSCRIPTS_HIDDEN,
			overwrites: [
				{ id: botRole.id, type: 0, allow: 0n, deny: Perm.ViewChannel },
			],
		});
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const posted = await setUpTickets(
			t.discord,
			config,
			guild.owner,
			category,
		);
		const { channel } = await pressTicketButton(t.discord, posted, member);

		const start = t.discord.mark();
		t.discord.userSends(channel, member, "hello, I need help");
		const ping = await t.discord.waitForBotMessage(channel, {
			after: start,
		});
		expect(ping.body.content).toBe(`<@&${ROLE}>`);
		expect(ping.body.allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [ROLE],
		});
	});
});
