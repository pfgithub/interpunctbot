// Write: the modal where a member writes a message for the bot to send in the channel, and
// the route of its button and submit.

import {
	designHint,
	designLayout,
	fail,
	labelled,
	modal,
	modalText,
	openModal,
	raw,
	readBox,
	reply,
	route,
	textInput,
	type Ctx,
	type Response,
} from "../../framework";
import { MESSAGE_CONTENT_MAX, MODAL_TEXT_MAX } from "./edit";

/** The Write modal: one message, or a design code from the website. */
export function writer(): Response {
	return openModal(
		modal({
			title: "Send a message",
			customId: sendRoute.id(),
			items: [
				labelled({
					label: "Message",
					description: "Text, or a design code from the website.",
					key: "value",
					input: textInput({
						style: "paragraph",
						minLength: 1,
						maxLength: MODAL_TEXT_MAX,
						required: true,
					}),
				}),
				modalText(raw(designHint("", undefined))),
			],
		}),
	);
}

/**
 * The Write button and modal (`SENDMSG`); the modal's text comes after. Both need Manage
 * Messages in the channel, checked again on the modal: permissions may have changed.
 */
export const sendRoute = route({
	prefix: "SENDMSG",
	requires: { guild: true, runner: ["manage_messages_here"] },
	parse: ([value]) => ({ value }),
	async handle(ctx: Ctx, { value }) {
		if (ctx.surface !== "modal") return writer();
		const text = ctx.input?.text("value") ?? value ?? "";
		if (!text.trim()) return fail("The message is empty.");
		const box = readBox(text);
		if ("problem" in box) return fail(raw(box.problem));
		if (box.design) {
			// never pings
			await ctx.discord.send(
				ctx.channelId,
				designLayout(box.design, (t) => raw(t)),
			);
			return reply(raw("Sent!"), {
				visibility: "private",
				tone: "success",
			});
		}
		if (text.length > MESSAGE_CONTENT_MAX)
			return fail(
				`A message can have at most ${MESSAGE_CONTENT_MAX} characters (that's ${text.length}).`,
			);
		// never pings
		await ctx.discord.send(ctx.channelId, { text: raw(text) });
		return reply(raw("Sent!"), { visibility: "private", tone: "success" });
	},
});
