// scripts/strings/contexts.mts: what a recorded send shows, and the strings in it.
import { expect, test } from "vitest";
import {
	contextOf,
	finders,
	stringsIn,
	textsOf,
} from "../../../scripts/strings/contexts.mts";

const sent = (route: string, body: unknown, response?: unknown) => ({
	label: "t.test.ts > a test",
	route,
	body,
	response,
	names: {},
});

test("an interaction's answer is a message, a modal or choices; a deferral is nothing", () => {
	const route = "POST /interactions/:id/:token/callback";
	expect(
		contextOf(sent(route, { type: 4, data: { content: "Hi", flags: 64 } })),
	).toMatchObject({ kind: "message", message: { content: "Hi", flags: 64 } });
	expect(
		contextOf(
			sent(route, { type: 9, data: { title: "Rule", components: [] } }),
		),
	).toMatchObject({ kind: "modal", modal: { title: "Rule" } });
	expect(
		contextOf(
			sent(route, {
				type: 8,
				data: { choices: [{ name: "a", value: "a" }] },
			}),
		),
	).toMatchObject({ kind: "choices" });
	expect(contextOf(sent(route, { type: 5 }))).toBeUndefined();
});

test("a sent or edited message is the message as stored after", () => {
	expect(
		contextOf(
			sent(
				"PATCH /channels/:channel/messages/:message",
				{ content: "new" },
				{ id: "1", content: "new", embeds: [{ title: "kept" }] },
			),
		),
	).toMatchObject({
		kind: "message",
		message: { content: "new", embeds: [{ title: "kept" }] },
	});
});

test("a context's strings are found in the texts it shows, not its ids", () => {
	const c = contextOf(
		sent("POST /channels/:channel/messages", {
			content: "Slowmode for <#123> is **5 minutes**.",
			components: [
				{
					type: 1,
					components: [
						{
							type: 2,
							label: "Cancel",
							custom_id: "Cancel the slowmode",
						},
					],
				},
			],
		}),
	)!;
	expect(textsOf(c)).toEqual([
		"Slowmode for <#123> is **5 minutes**.",
		"Cancel",
	]);
	const find = finders([
		{ id: "a", text: "Slowmode for <#{}> is {}." },
		{ id: "b", text: "Cancel" },
		{ id: "c", text: "Cancel the slowmode" },
	]);
	expect(stringsIn(c, find).sort()).toEqual(["a", "b"]);
});
