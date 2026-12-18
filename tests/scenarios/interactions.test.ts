// Interaction responses: Discord takes exactly one initial response per
// interaction, within 3 s. The fake rejects a second one (40060 "Interaction has
// already been acknowledged") and a late one (10062 "Unknown interaction"), and
// useBot() fails any test where the bot sent one. These tests make Discord slow
// to show the bot still answers exactly once, in time.

import { describe, expect, it } from "vitest";
import { useBot } from "../harness/bot";
import type { FakeMessage } from "../../sim/fake-discord";
import { sleep } from "../../src/lib/sleep";
import { ROUTES } from "../../sim/fake-discord/route-names";
import { waitForBot } from "../../sim/fake-discord/waiting";

const EPHEMERAL = 1 << 6;

describe("interaction responses", () => {
	const t = useBot();

	function setup() {
		const guild = t.discord.createGuild();
		const general = guild.addChannel("general");
		const alice = guild.addUser("alice");
		const botRole = guild.botRole;
		const cool = guild.addRole("cool");
		botRole.position = 10;
		t.discord.deliverGuild(guild);
		return { guild, general, alice, cool, owner: guild.owner };
	}

	/**
	 * The interaction's responses once there are `n` and the bot is done: its handler has
	 * finished and none of its REST calls (a response still on its way) is in flight.
	 */
	async function waitResponses(ix: { id: string }, n: number) {
		await t.discord.waitForInteractionResponse(ix, {
			nth: n - 1,
			timeout: 8_000,
		});
		await waitForBot(t.discord);
		return t.discord.interactionResponses.get(ix.id)!;
	}

	/** A role button for @cool, as /panel posts it (`GRANTROLE|<role>|<sender>`). */
	function grantRoleButton(s: ReturnType<typeof setup>): FakeMessage {
		const msg = t.discord.existingMessage(
			s.general,
			t.discord.botUser,
			"Get a role",
		);
		msg.components = [
			{
				type: 1,
				components: [
					{
						type: 2,
						style: 2,
						label: "Cool",
						custom_id: `GRANTROLE|${s.cool.id}|${s.owner.id}`,
					},
				],
			},
		];
		return msg;
	}
	const customId = (msg: FakeMessage) =>
		(msg.components as any[])[0].components[0].custom_id as string;

	it("the fake rejects a second initial response, like Discord", async () => {
		const s = setup();
		const ix = t.discord.slashCommand(s.general, s.alice, "test");
		await waitResponses(ix, 1);
		const url = `${t.discord.apiUrl}/v10/interactions/${ix.id}/${ix.token}/callback`;
		const res = await fetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ type: 6 }),
		});
		expect(res.status).toBe(400);
		expect(((await res.json()) as any).code).toBe(40060);
		expect(
			t.discord.interactionErrors.splice(0).map((e) => e.code),
		).toEqual([40060]);
	});

	it("the fake rejects an initial response after 3 s, like Discord", async () => {
		t.bot.allowErrorLogs();
		const s = setup();
		t.discord.interactionDeadlineMs = 0;
		try {
			const ix = t.discord.slashCommand(s.general, s.alice, "test");
			await t.discord.waitForCall(
				(c) =>
					c.route === ROUTES.callback &&
					c.params.interaction === ix.id,
			);
			await waitForBot(t.discord);
			expect(
				t.discord.interactionErrors.splice(0).map((e) => e.code),
			).toContain(10062);
		} finally {
			t.discord.interactionDeadlineMs = 3000;
		}
	});

	it("a reply still in flight when the auto-defer fires is the only response", async () => {
		// The responder defers by itself if nothing answered within ~2 s. A reply sent
		// before then but still waiting for Discord counts as the answer: a defer on top
		// would be "Interaction has already been acknowledged".
		const s = setup();
		t.discord.slowRoutes.set(ROUTES.callback, 2500);
		const ix = t.discord.slashCommand(s.general, s.alice, "test");
		// the reply lands at ~2.5 s, past the auto-defer's deadline; a defer sent at ~2 s
		// would still be in flight then (landing at ~4.5 s), which waitResponses waits for
		const responses = await waitResponses(ix, 1);
		expect(responses.map((r) => [r.kind, r.type])).toEqual([
			["callback", 4],
		]);
		expect(t.discord.redact(responses[0]!.data.content)).toBe(
			"<:success:0> inter·punct is online and can reply.",
		);
	});

	it("a button handler slower than 3 s is deferred in time, then answered with a followup", async () => {
		const s = setup();
		const msg = grantRoleButton(s);
		t.discord.slowRoutes.set(
			"PUT /guilds/:guild/members/:user/roles/:role",
			3200,
		);
		const ix = t.discord.clickButton(msg, s.alice, customId(msg));
		const responses = await waitResponses(ix, 2);
		expect(responses.map((r) => [r.kind, r.type])).toEqual([
			["callback", 6],
			["followup", undefined],
		]);
		expect(responses[1]!.data.flags & EPHEMERAL).toBe(EPHEMERAL);
		expect(t.discord.redact(responses[1]!.data.content)).toBe(
			"You have <@&<role:cool>> now. Press the button again to take it off.",
		);
		expect(s.guild.members.get(s.alice.id)!.roles).toContain(s.cool.id);
	});

	it("a fast button handler isn't deferred", async () => {
		const s = setup();
		const msg = grantRoleButton(s);
		const ix = t.discord.clickButton(msg, s.alice, customId(msg));
		// past the auto-defer's deadline (2 s after the bot got the interaction)
		await sleep(2500);
		const responses = await waitResponses(ix, 1);
		expect(responses.map((r) => [r.kind, r.type])).toEqual([
			["callback", 4],
		]);
	});
});
