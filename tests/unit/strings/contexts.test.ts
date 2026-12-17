// scripts/strings/contexts.mts: what a recorded send shows, and the entries in it.
import { expect, test } from "vitest";
import {
	contextOf,
	keysOf,
	untraced,
	type PlacedTree,
} from "../../../scripts/strings/contexts.mts";
import type { TextNode } from "../../../src/bot/framework/text-tree.ts";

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

const piece = (key: string, strings: string[], values: TextNode[] = []) =>
	({
		k: "entry",
		key,
		node: { k: "piece", strings, values },
	}) as const;
const tree = (path: (string | number)[], node: TextNode): PlacedTree => ({
	path,
	tree: node,
});

test("a context's entries are the keys in its trees, a value's too", () => {
	const c = contextOf(sent("POST /channels/:channel/messages", {}), [
		{
			keys: ["content"],
			trees: [
				tree(
					["content"],
					piece(
						"channels.isNow",
						["Slowmode for <#123> is ", "."],
						[piece("format.duration", ["5 minutes"])],
					),
				),
			],
		},
	])!;
	expect([...keysOf(c)]).toEqual(["channels.isNow", "format.duration"]);
});

test("an edit's trees replace the fields it sent; the others stay from before", () => {
	const c = contextOf(
		{
			...sent("PATCH /channels/:channel/messages/:message", {}),
			message: { id: "1", content: "b", embeds: [{ title: "t" }] },
		},
		[
			{
				keys: ["content", "embeds"],
				trees: [
					tree(["content"], piece("a", ["a"])),
					tree(["embeds", 0, "title"], piece("t", ["t"])),
				],
			},
			{
				keys: ["content"],
				trees: [tree(["content"], piece("b", ["b"]))],
			},
		],
	)!;
	expect([...keysOf(c)].sort()).toEqual(["b", "t"]);
});

test("an interaction's trees are those under its data", () => {
	const c = contextOf(
		sent("POST /interactions/:id/:token/callback", {
			type: 4,
			data: { content: "Hi" },
		}),
		[{ keys: [], trees: [tree(["data", "content"], piece("hi", ["Hi"]))] }],
	)!;
	expect(c.trees).toEqual([tree(["content"], piece("hi", ["Hi"]))]);
});

test("untraced: the words outside the entries, and texts with no tree", () => {
	const c = contextOf(
		sent("POST /channels/:channel/messages", {
			content: "Hi Bob.",
			components: [
				{
					type: 1,
					components: [{ type: 2, label: "Go", custom_id: "c" }],
				},
			],
		}),
		[
			{
				keys: ["content"],
				trees: [
					tree(["content"], {
						k: "seq",
						nodes: [
							piece("x.hi", ["Hi"]),
							{ k: "str", s: " Bob" },
							{ k: "piece", strings: ["."], values: [] },
						],
					}),
				],
			},
		],
	)!;
	expect(untraced(c)).toEqual([" Bob", "Go"]);
});
