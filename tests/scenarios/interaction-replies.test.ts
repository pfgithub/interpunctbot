// The fake's storeInteractionReplies mode (used by the demo and the flows in demo/): an
// interaction's reply, deferred reply and followups become messages in the channel, as on
// Discord, so a reply's buttons can be clicked like any message's. Ephemeral ones are seen
// only by the user who interacted. First with the bot answering, then the REST calls a bot
// would make, sent by hand.

import { afterEach, describe, expect, it } from "vitest";
import { FakeDiscord } from "../../sim/fake-discord";
import { useBot } from "../harness/bot";
import { subcommand } from "../harness/slash-options";

const EPHEMERAL = 1 << 6;
const LOADING = 1 << 7;
const V2 = 1 << 15;

describe("interaction replies stored as messages", () => {
	const t = useBot({ extraFeatures: ["test"] });

	function setup() {
		t.discord.storeInteractionReplies = true;
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const member = t.discord.createUser("member");
		guild.addMember(member);
		t.discord.deliverGuild(guild);
		return { guild, general, owner: guild.owner, member };
	}
	it("a reply is a message with interaction_metadata, echoed over the gateway", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.owner, "fwnew", [
			subcommand("card"),
		]);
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
		const ix = t.discord.slashCommand(s.general, s.owner, "fwnew", [
			subcommand("slowcard"),
		]);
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

	it("the bot reads the echoed replies without errors", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.owner, "fwnew", [
			subcommand("card"),
		]);
		await t.discord.waitForInteractionResponse(ix);
		const msg = t.discord.replyMessages.get(ix.id)!;
		expect(msg.interaction_metadata).toMatchObject({
			authorizing_integration_owners: { "0": s.guild.id },
		});
		// the bot gets the MESSAGE_CREATE for its reply (a ping proves it handled it first)
		const start = t.discord.mark();
		t.discord.userSends(s.general, s.owner, "ip!ping");
		await t.discord.waitForBotMessage(s.general, { after: start });
		// errors it logged fail the test (tests/harness/bot.ts)
	});

	it("off by default: replies are only in interactionResponses", async () => {
		const s = setup();
		t.discord.storeInteractionReplies = false;
		const before = t.discord.botMessagesIn(s.general).length;
		const ix = t.discord.slashCommand(s.general, s.owner, "fwnew", [
			subcommand("card"),
		]);
		await t.discord.waitForInteractionResponse(ix);
		expect(t.discord.replyMessages.has(ix.id)).toBe(false);
		expect(t.discord.botMessagesIn(s.general)).toHaveLength(before);
	});
});

describe("interaction replies stored as messages, without a bot", () => {
	let discord: FakeDiscord | undefined;
	afterEach(async () => {
		await discord?.stop();
		discord = undefined;
	});

	async function call(
		d: FakeDiscord,
		method: string,
		path: string,
		body?: any,
	) {
		const res = await fetch(`${d.apiUrl}/v10${path}`, {
			method,
			headers: { "content-type": "application/json" },
			body: body === undefined ? undefined : JSON.stringify(body),
		});
		return {
			status: res.status,
			body: (res.status === 204 ? undefined : await res.json()) as any,
		};
	}

	it("defer, followup fills it, second followup is ephemeral, edit and delete it", async () => {
		const d = (discord = await FakeDiscord.start());
		d.storeInteractionReplies = true;
		const guild = d.createGuild();
		const general = guild.addChannel("general");
		const ix = d.interact(
			2,
			general,
			guild.owner,
			{ name: "x", type: 1 },
			{ name: "x" },
		);
		const hook = `/webhooks/${d.applicationId}/${ix.token}`;
		// a followup answers with its message only when asked to (?wait=true), as Discord's does
		const followup = `${hook}?wait=true`;
		await call(d, "POST", `/interactions/${ix.id}/${ix.token}/callback`, {
			type: 5,
		});
		const reply = d.replyMessages.get(ix.id)!;
		expect(reply.flags & (1 << 7)).toBe(1 << 7);

		const first = await call(d, "POST", followup, { content: "done" });
		expect(first.body.id).toBe(reply.id);
		expect(reply.content).toBe("done");
		expect(reply.flags & (1 << 7)).toBe(0);

		const second = await call(d, "POST", followup, {
			content: "only you",
			flags: 64,
		});
		expect(second.body.id).not.toBe(reply.id);
		expect(d.ephemeralFor.get(second.body.id)).toBe(guild.owner.id);
		expect(second.body.interaction_metadata).toMatchObject({ name: "x" });

		await call(d, "PATCH", `${hook}/messages/${second.body.id}`, {
			content: "edited",
		});
		expect(d.messages.get(second.body.id)!.content).toBe("edited");
		const del = await call(
			d,
			"DELETE",
			`${hook}/messages/${second.body.id}`,
		);
		expect(del.status).toBe(204);
		expect(d.messages.get(second.body.id)!.deleted).toBe(true);
		// another interaction's token can't reach it
		expect(
			(await call(d, "PATCH", `${hook}/messages/${reply.id}x`, {}))
				.status,
		).toBe(404);
		expect(d.unhandled).toEqual([]);
	});
});
