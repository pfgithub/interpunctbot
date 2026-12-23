// ctx.features (context.ts): what features offer each other through their hooks.

import { expect, test } from "vitest";
import type { Feature } from "../../../../src/bot/framework/feature";
import type { FetchedMessage } from "../../../../src/bot/framework/context";
import { raw } from "../../../../src/bot/framework/markup";
import { reply } from "../../../../src/bot/framework/response";
import { testCtx } from "../../helpers/test-ctx";
import { asChannelId, asMessageId, asUserId } from "../../helpers/ids";
import { markdownOf } from "../../../../src/bot/framework";

const features: Feature[] = [
	{ name: "quiet" },
	{
		name: "a",
		diagnose: async () => raw("### A"),
		messageEditor: async (_ctx, m) =>
			m.content === "a's" ? reply("edit a") : undefined,
	},
	{ name: "b", diagnose: async () => undefined },
	{
		name: "c",
		diagnose: async (ctx) => raw("### C in " + ctx.guild.id),
		messageEditor: async () => reply("edit c"),
	},
];
const message = (content: string): FetchedMessage => ({
	id: asMessageId("5"),
	channelId: asChannelId("2"),
	authorId: asUserId("100"),
	content,
});

test("diagnostics: each feature's part, in order; none outside a server", async () => {
	const inServer = testCtx({ features, guildId: "1" });
	expect(
		(await inServer.features.diagnostics()).map((p) => markdownOf(p.text)),
	).toEqual(["### A", "### C in 1"]);
	const inDm = testCtx({ features, guildId: null });
	expect(await inDm.features.diagnostics()).toEqual([]);
});

test("editorFor: the first feature with an editor for the message", async () => {
	const ctx = testCtx({ features, guildId: "1" });
	// as JSON: a Text is its markdown and pings
	const editor = async (m: string): Promise<unknown> =>
		JSON.parse(JSON.stringify(await ctx.features.editorFor(message(m))));
	expect(await editor("a's")).toMatchObject({
		kind: "reply",
		message: { text: { markdown: "edit a" } },
	});
	expect(await editor("other")).toMatchObject({
		message: { text: { markdown: "edit c" } },
	});
	expect(
		await testCtx({ features: [], guildId: "1" }).features.editorFor(
			message("a's"),
		),
	).toBeUndefined();
});
