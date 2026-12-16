// The fake reads mentions as Discord does: messageToApi lists the users and roles a message's
// content mentions (in the guild), and pingsOf says who a stored message pings under its
// allowed_mentions.

import { afterEach, describe, expect, it } from "vitest";
import { AllowedMentionsTypes } from "discord-api-types/v10";
import { FakeDiscord } from "../../../../sim/fake-discord";

let discord: FakeDiscord | undefined;
afterEach(async () => {
	await discord?.stop();
	discord = undefined;
});

async function setup() {
	const d = (discord = await FakeDiscord.start());
	const guild = d.createGuild();
	const general = guild.addChannel("general");
	const alice = d.createUser("alice");
	guild.addMember(alice);
	const outsider = d.createUser("outsider");
	const role = guild.addRole("mods");
	return { d, guild, general, alice, outsider, role };
}

describe("messageToApi mentions", () => {
	it("lists the guild members and roles the content mentions, once each", async () => {
		const { d, general, alice, outsider, role } = await setup();
		const msg = d.createMessage(
			general,
			alice,
			`<@${alice.id}> <@!${alice.id}> <@${outsider.id}> <@&${role.id}> <@&999>`,
		);
		const api = d.messageToApi(msg);
		expect(api.mentions).toEqual([
			expect.objectContaining({
				id: alice.id,
				member: expect.anything(),
			}),
		]);
		expect(api.mention_roles).toEqual([role.id]);
	});

	it("keeps mentions the message already has", async () => {
		const { d, general, alice, role } = await setup();
		const msg = d.createMessage(general, alice, "no mentions", {
			mentions: [alice],
			mention_roles: [role.id],
		});
		const api = d.messageToApi(msg);
		expect(api.mentions).toEqual([alice]);
		expect(api.mention_roles).toEqual([role.id]);
	});
});

describe("pingsOf", () => {
	it("without allowed_mentions: every user mentioned, and @everyone", async () => {
		const { d, general, alice } = await setup();
		const msg = d.createMessage(general, alice, `@everyone <@${alice.id}>`);
		expect(d.pingsOf(msg)).toEqual({ users: [alice.id], everyone: true });
	});

	it("with allowed_mentions: only the listed users, and @everyone when parsed", async () => {
		const { d, general, alice, outsider } = await setup();
		const msg = d.createMessage(
			general,
			alice,
			`@here <@${alice.id}> <@${outsider.id}>`,
		);
		d.allowedMentions.set(msg.id, { parse: [], users: [outsider.id] });
		expect(d.pingsOf(msg)).toEqual({
			users: [outsider.id],
			everyone: false,
		});
		d.allowedMentions.set(msg.id, {
			parse: [AllowedMentionsTypes.Everyone, AllowedMentionsTypes.User],
		});
		expect(d.pingsOf(msg)).toEqual({
			users: [alice.id, outsider.id],
			everyone: true,
		});
	});

	it("a reply pings the replied message's author only with replied_user", async () => {
		const { d, general, alice, outsider } = await setup();
		const first = d.createMessage(general, outsider, "question");
		const reply = d.createMessage(general, alice, "answer", {
			type: 19,
			message_reference: { message_id: first.id },
		});
		d.allowedMentions.set(reply.id, { parse: [] });
		expect(d.pingsOf(reply).users).toEqual([]);
		d.allowedMentions.set(reply.id, { parse: [], replied_user: true });
		expect(d.pingsOf(reply).users).toEqual([outsider.id]);
	});
});
