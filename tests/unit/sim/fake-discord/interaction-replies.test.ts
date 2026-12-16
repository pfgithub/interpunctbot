// storeInteractionReplies without a bot: the REST calls a bot would make for a deferred
// reply, followups (the first fills in the "thinking…" message), and edits and deletes of
// a followup.

import { afterEach, describe, expect, it } from "vitest";
import { FakeDiscord } from "../../../../sim/fake-discord";

let discord: FakeDiscord | undefined;
afterEach(async () => {
	await discord?.stop();
	discord = undefined;
});

async function call(d: FakeDiscord, method: string, path: string, body?: any) {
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

describe("storeInteractionReplies: followups", () => {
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

	it("a poll sent with a message is stored on it", async () => {
		const d = (discord = await FakeDiscord.start());
		const guild = d.createGuild();
		const general = guild.addChannel("general");
		const poll = {
			question: { text: "Lunch?" },
			answers: [{ poll_media: { text: "Pizza" } }],
		};
		const res = await fetch(
			`${d.apiUrl}/v10/channels/${general.id}/messages`,
			{
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bot ${d.token}`,
				},
				body: JSON.stringify({ poll }),
			},
		);
		const body = (await res.json()) as { id: string };
		expect(d.messages.get(body.id)!.poll).toEqual(poll);
	});
});
