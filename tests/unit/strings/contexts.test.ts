// scripts/strings/contexts.mts: what a recorded send shows, and the strings in it.
import { expect, test } from "vitest";
import { contextOf, placesIn } from "../../../scripts/strings/contexts.mts";
import { marked } from "../../../sim/string-marks.ts";

const sent = (route: string, body: unknown) => ({
	label: "t.test.ts > a test",
	route,
	body,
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

test("an edited message is what was sent for it over the message as stored", () => {
	expect(
		contextOf({
			...sent("PATCH /channels/:channel/messages/:message", {
				content: "new",
			}),
			message: { id: "1", content: "new", embeds: [{ title: "kept" }] },
		}),
	).toMatchObject({
		kind: "message",
		message: { content: "new", embeds: [{ title: "kept" }] },
	});
});

test("a context's strings are its marks, in the texts it shows", () => {
	const c = contextOf(
		sent("POST /channels/:channel/messages", {
			content: marked(
				4,
				`Slowmode for <#123> is ${marked(9, "5 minutes")}.`,
			),
			components: [
				{
					type: 1,
					components: [
						{ type: 2, label: marked(2, "Cancel"), custom_id: "c" },
					],
				},
			],
		}),
	)!;
	expect(placesIn(c)).toEqual({ places: [4, 9, 2], broken: 0 });
});
