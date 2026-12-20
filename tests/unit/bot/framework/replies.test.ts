// A reply's onSent (the posted message's id, to edit it later) and replyTo (a reply to a
// message): onSent runs on an interaction answer only when Discord says where it went;
// replyTo is for text commands only, a programming error on an interaction answer.

import { describe, expect, it } from "vitest";
import { command } from "../../../../src/bot/framework/command";
import { raw } from "../../../../src/bot/framework/markup";
import { reply } from "../../../../src/bot/framework/response";
import { fwHarness } from "../../helpers/framework-harness";
import { slash } from "../../helpers/interactions";

const docs = { usage: "x", description: "X", examples: [] };

describe("onSent and replyTo", () => {
	const edited = command({
		name: "edited",
		docs,
		args: {},
		run: (ctx) =>
			reply(raw("first"), {
				tone: "success",
				onSent: async (sent) => {
					await ctx.discord.edit(sent.channelId, sent.messageId, {
						text: raw("second"),
					});
				},
			}),
	});
	const answer = command({
		name: "answer",
		docs,
		args: {},
		run: () => reply({ text: raw("hi"), replyTo: "50" }),
	});
	const feature = { name: "f", commands: [edited, answer] };

	it("onSent gets the text reply's channel and message", async () => {
		const h = await fwHarness([feature]);
		await h.text("edited");
		expect(h.sent).toEqual([
			{
				send: "20",
				body: expect.objectContaining({
					content: "<@30>, <:success:0> first",
				}),
				files: [],
			},
			{
				edit: ["20", "999"],
				body: expect.objectContaining({ content: "second" }),
				files: [],
			},
		]);
	});

	it("replyTo sends a message_reference", async () => {
		const h = await fwHarness([feature]);
		await h.text("answer");
		expect(h.sent).toMatchObject([
			{
				body: {
					content: "<@30>, hi",
					message_reference: {
						message_id: "50",
						fail_if_not_exists: false,
					},
				},
			},
		]);
	});

	it("an interaction answer can't reply to a message; onSent waits for where it went", async () => {
		const h = await fwHarness([feature]);
		await h.handle(slash("edited"));
		await h.handle(slash("answer"));
		expect(h.reports.map((r) => String(r[2]))).toEqual([
			"Error: replyTo: an interaction answer can't reply to a message",
		]);
		// this responder doesn't say where the answer went: nothing is edited
		expect(h.sent.some((s) => "edit" in s)).toBe(false);
	});
});
