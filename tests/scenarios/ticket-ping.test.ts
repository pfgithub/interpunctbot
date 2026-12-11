import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

// The ticket ping (`ticket ping`): sent once, when the ticket's creator sends their first
// message, and it must actually notify whoever it mentions (allowed_mentions lists exactly
// those roles/users). Configs are seeded the way the old bot stored them, in the shapes
// guilds.ticket.main.ping can have: a role, a user, several roles and users with text,
// and @everyone.
const ROLE = "910000000000000011";
const ROLE2 = "910000000000000012";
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
		name: "@everyone",
		guild: "910000000000000005",
		ping: "@everyone",
		allowed: { parse: ["everyone"], users: [], roles: [] },
	},
];

describe("tickets: the staff ping after the creator's first message", () => {
	const t = useBot({
		async beforeStart(query) {
			for (const c of cases) {
				await query(
					"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
					[c.guild, JSON.stringify({ main: { ping: c.ping } })],
				);
			}
			await query(
				"insert into guilds (id, prefix, ticket) values (?, 'ip!', ?)",
				[
					GUILD_HIDDEN_TRANSCRIPTS,
					JSON.stringify({
						main: {
							ping: `<@&${ROLE}>`,
							transcripts: TRANSCRIPTS_HIDDEN,
						},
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
			const requests = guild.addChannel("rank-requests");
			const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
			guild.addChannel("TICKETS", {
				type: 4,
				overwrites: [
					{ id: guild.id, type: 0, allow: 0n, deny: 1024n },
					{ id: botRole.id, type: 0, allow: 1024n, deny: 0n },
				],
			});
			const member = t.discord.makeUser("member");
			guild.addMember(member);
			t.discord.deliverGuild(guild);
			const invitation = t.discord.userSends(
				requests,
				guild.owner,
				"React 📬 to open a ticket.",
			);

			for (const cmd of [
				"ip!ticket category TICKETS",
				`ip!ticket invitation https://discord.com/channels/${guild.id}/${requests.id}/${invitation.id}`,
			]) {
				const start = t.discord.mark();
				t.discord.userSends(config, guild.owner, cmd);
				const reply = await t.discord.waitForBotMessage(config, {
					after: start,
				});
				expect(reply.body.content, cmd).toMatch(/<:success:/);
			}

			// open the ticket; nothing pings yet
			let start = t.discord.mark();
			t.discord.userReacts(invitation, member, "📬");
			await t.discord.waitForCall(
				(c2) => c2.route === "POST /guilds/:guild_id/channels",
				{ after: start },
			);
			const channel = t.discord.channelNamed(
				guild,
				"ticket-" + member.id,
			)!;
			await t.discord.waitForBotMessage(channel, { after: start });
			await t.discord.waitForCall(
				(c2) =>
					c2.route.startsWith(
						"PUT /channels/:channel_id/messages/:message_id/reactions",
					) &&
					c2.params.channel_id === channel.id &&
					c2.params.emoji === "📬",
				{ after: start },
			);
			// opening doesn't send the ping
			expect(
				t.discord.callsSince(
					start,
					(c2) =>
						c2.route === "POST /channels/:channel_id/messages" &&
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
			await new Promise((r) => setTimeout(r, 400));
			expect(
				t.discord.callsSince(later, (c2) => c2.method !== "GET"),
			).toEqual([]);
		});
	}

	it("still pings when the transcripts channel can't be posted to", async () => {
		t.discord.allowPings();
		const guild = t.discord.createGuild({ id: GUILD_HIDDEN_TRANSCRIPTS });
		const config = guild.addChannel("config");
		const requests = guild.addChannel("rank-requests");
		const botRole = guild.roles.find((r) => r.name === "inter·punct")!;
		guild.addChannel("TICKETS", {
			type: 4,
			overwrites: [
				{ id: guild.id, type: 0, allow: 0n, deny: 1024n },
				{ id: botRole.id, type: 0, allow: 1024n, deny: 0n },
			],
		});
		guild.addChannel("transcripts", {
			id: TRANSCRIPTS_HIDDEN,
			overwrites: [{ id: botRole.id, type: 0, allow: 0n, deny: 1024n }],
		});
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		const invitation = t.discord.userSends(
			requests,
			guild.owner,
			"React 📬 to open a ticket.",
		);
		for (const cmd of [
			"ip!ticket category TICKETS",
			`ip!ticket invitation https://discord.com/channels/${guild.id}/${requests.id}/${invitation.id}`,
		]) {
			const start = t.discord.mark();
			t.discord.userSends(config, guild.owner, cmd);
			const reply = await t.discord.waitForBotMessage(config, {
				after: start,
			});
			expect(reply.body.content, cmd).toMatch(/<:success:/);
		}
		let start = t.discord.mark();
		t.discord.userReacts(invitation, member, "📬");
		await t.discord.waitForCall(
			(c2) => c2.route === "POST /guilds/:guild_id/channels",
			{ after: start },
		);
		const channel = t.discord.channelNamed(guild, "ticket-" + member.id)!;
		await t.discord.waitForCall(
			(c2) =>
				c2.route.startsWith(
					"PUT /channels/:channel_id/messages/:message_id/reactions",
				) &&
				c2.params.channel_id === channel.id &&
				c2.params.emoji === "📬",
			{ after: start },
		);

		start = t.discord.mark();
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
