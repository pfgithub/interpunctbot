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
	type ModalItem,
	type Response,
	MAX_CONTENT,
	MAX_MODAL_TEXT,
} from "../../framework";

/** The Write modal: one message, or a design code from the website. */
export function writer(): Response {
	return openModal(
		modal({
			title: "Send a message",
			customId: sendRoute.id(),
			items: [messageField(), modalText(raw(designHint("", undefined)))],
		}),
	);
}

/**
 * The Write and Edit modals' field: text or a design code, holding `value` (the message
 * being edited) when it fits.
 */
export function messageField(value?: string): ModalItem {
	return labelled({
		label: "Message",
		description: "Text, or a design code from the website.",
		key: "value",
		input: textInput({
			style: "paragraph",
			minLength: 1,
			maxLength: MAX_MODAL_TEXT,
			required: true,
			...(value && value.length <= MAX_MODAL_TEXT ? { value } : {}),
		}),
	});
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
		if (text.length > MAX_CONTENT)
			return fail(
				`A message can have at most ${MAX_CONTENT} characters (that's ${text.length}).`,
			);
		// never pings
		await ctx.discord.send(ctx.channelId, { text: raw(text) });
		return reply(raw("Sent!"), { visibility: "private", tone: "success" });
	},
});
