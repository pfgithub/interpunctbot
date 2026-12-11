// The fake's storeInteractionReplies mode (used by the demo and the flows in demo/): an
// interaction's reply, deferred reply and followups become messages in the channel, as on
// Discord, so a reply's buttons can be clicked like any message's. Ephemeral ones are seen
// only by the user who interacted.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";

const EPHEMERAL = 1 << 6;
const LOADING = 1 << 7;
const V2 = 1 << 15;

describe("interaction replies stored as messages", () => {
	const t = useBot({ env: { INTERPUNCT_TEST_FEATURE: "1" } });

	function setup() {
		t.discord.storeInteractionReplies = true;
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.makeUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner, member };
	}
	const sub = (name: string, options: unknown[] = []) => [
		{ type: 1, name, options },
	];

	it("a reply is a message with interaction_metadata, echoed over the gateway", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(
			s.general,
			s.owner,
			"fwnew",
			sub("card"),
		);
		await t.discord.waitForInteractionResponse(ix);
		const msg = t.discord.replyMessages.get(ix.id)!;
		expect(msg.channel_id).toBe(s.general.id);
		expect(msg.flags & V2).toBe(V2);
		expect(msg.interaction_metadata).toMatchObject({
			id: ix.id,
			type: 2,
			name: "fwnew",
			user: { id: s.owner.id },
		});
		expect(t.discord.ephemeralFor.has(msg.id)).toBe(false);
		await expect
			.poll(() =>
				t.discord.gatewaySent.some(
					(p) =>
						p.t === "MESSAGE_CREATE" &&
						(p.d as { id: string }).id === msg.id,
				),
			)
			.toBe(true);
	});

	it("a deferred reply is 'thinking' until the @original edit fills it in", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(
			s.general,
			s.owner,
			"fwnew",
			sub("slowcard"),
		);
		await t.discord.waitForInteractionResponse(ix);
		const msg = t.discord.replyMessages.get(ix.id)!;
		await t.discord.waitForInteractionResponse(ix, { nth: 1 });
		expect(msg.flags & LOADING).toBe(0);
		expect(msg.flags & V2).toBe(V2);
		expect(msg.edited_timestamp).not.toBeNull();
	});

	it("an ephemeral reply is seen only by its user and can't be read over the channel routes", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.member, "set", [
			{
				type: 1,
				name: "prefix",
				options: [{ type: 3, name: "to", value: "!!" }],
			},
		]);
		const r = await t.discord.waitForInteractionResponse(ix);
		expect(r.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		const msg = t.discord.replyMessages.get(ix.id)!;
		expect(t.discord.ephemeralFor.get(msg.id)).toBe(s.member.id);
		const res = await fetch(
			`${t.discord.apiUrl}/v10/channels/${s.general.id}/messages/${msg.id}`,
			{ headers: { authorization: `Bot ${t.discord.token}` } },
		);
		expect(res.status).toBe(404);
	});

	it("a reply's buttons can be clicked; the update edits the reply", async () => {
		const s = setup();
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "ip!fwnew flip");
		await t.discord.waitForBotMessage(s.general, { after: start });
		const card = t.discord.botMessagesIn(s.general).at(-1)!;
		const upgrade = (card.components as any[])[0].components[0];
		expect(upgrade.label).toBe("Upgrade");
		const ix = t.discord.clickButton(card, s.owner, upgrade.custom_id);
		expect((await t.discord.waitForInteractionResponse(ix)).type).toBe(7);
		expect(card.flags & V2).toBe(V2);
		// an UPDATE_MESSAGE stores no new message
		expect(t.discord.replyMessages.has(ix.id)).toBe(false);
	});

	it("discord.js reads the echoed replies without errors", async () => {
		const s = setup();
		const from = t.bot.output().length;
		const ix = t.discord.slashCommand(
			s.general,
			s.owner,
			"fwnew",
			sub("card"),
		);
		await t.discord.waitForInteractionResponse(ix);
		const msg = t.discord.replyMessages.get(ix.id)!;
		expect(msg.interaction_metadata).toMatchObject({
			authorizing_integration_owners: { "0": s.guild.id },
		});
		// the bot gets the MESSAGE_CREATE for its reply (a ping proves it handled it first)
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "ip!ping");
		await t.discord.waitForBotMessage(s.general, { after: start });
		expect(t.bot.output().slice(from)).not.toMatch(/unhandled|TypeError/);
	});

	it("off by default: replies are only in interactionResponses", async () => {
		const s = setup();
		t.discord.storeInteractionReplies = false;
		const before = t.discord.botMessagesIn(s.general).length;
		const ix = t.discord.slashCommand(
			s.general,
			s.owner,
			"fwnew",
			sub("card"),
		);
		await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.replyMessages.has(ix.id)).toBe(false);
		expect(t.discord.botMessagesIn(s.general)).toHaveLength(before);
	});
});
