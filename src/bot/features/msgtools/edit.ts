// Edit: the editor for a message the bot sent (a modal with its text or design code), who
// may use it, and the Edit button that opens it from a text command.

import { hasPermissions } from "../../../lib/permissions";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	button,
	designCode,
	designHint,
	designLayout,
	fitsLimits,
	fail,
	isDesignCode,
	labelled,
	message,
	messageUrl,
	modal,
	modalText,
	openModal,
	postedDesign,
	postedRows,
	raw,
	readBox,
	reply,
	route,
	starterDesign,
	textBlock,
	textInput,
	type Ctx,
	type Design,
	type Layout,
	type FetchedMessage,
	type Response,
} from "../../framework";
import { permissionsIn } from "./permissions";

/** Discord's limit for a text input in a modal. */
export const MODAL_TEXT_MAX = 4000;
/** Discord's limit for a message's content. */
export const MESSAGE_CONTENT_MAX = 2000;

/** The message is the bot's and the user has Manage Messages in its channel. */
export function canEdit(ctx: Ctx, m: FetchedMessage): boolean {
	return editRefusal(ctx, m) === undefined;
}

/** Why the user can't edit `m`, or undefined if they can. */
export function editRefusal(ctx: Ctx, m: FetchedMessage): Response | undefined {
	if (m.authorId !== ctx.guilds.botUserId)
		return fail(
			raw(
				`The message you linked was sent by <@${m.authorId}>, but I can only edit my own messages.`,
			),
		);
	if (!hasPermissions(permissionsIn(ctx, m), P.ManageMessages))
		return fail(
			raw(
				`You need permission to Manage Messages in <#${m.channelId}> in order to edit my message.`,
			),
		);
	return undefined;
}

/**
 * The Edit button and modal (`EDITMSG|<channel>|<message>`); the modal's text comes after.
 * Permissions are checked on the message when the button is pressed and again when the
 * modal is sent (they may have changed).
 */
export const editRoute = route({
	prefix: "EDITMSG",
	parse: ([channelId = "", messageId = "", value]) => ({
		channelId,
		messageId,
		value,
	}),
	async handle(ctx, { channelId, messageId, value }) {
		const m =
			channelId && messageId
				? await ctx.discord.fetchMessage(channelId, messageId)
				: undefined;
		if (!m) return fail("I can't find that message any more.");
		const refused = editRefusal(ctx, m);
		if (refused) return refused;
		if (ctx.surface !== "modal") return editor(m);
		const text = ctx.input?.text("value") ?? value ?? "";
		if (isDesignCode(text) || m.layout) {
			// the bot's own rows (role buttons, a ticket's Close and rank menu) stay as they
			// were, where the design's blocks for them are
			const kept = postedRows(m);
			const box = readBox(text, (t) => t, ["row"]);
			if ("problem" in box) return fail(raw(box.problem));
			// a fancy message can't go back to plain: plain text goes in a layout
			const view: Layout = box.design
				? designLayout(box.design, (t) => raw(t), { row: kept })
				: { layout: [textBlock(raw(text)), ...kept] };
			if (!fitsLimits(view))
				return fail(
					"That design and my buttons on the message are too many parts for one message. Make the design smaller.",
				);
			await ctx.discord.edit(m.channelId, m.id, view);
		} else {
			if (text.length > MESSAGE_CONTENT_MAX)
				return fail(
					`I can't edit in more than ${MESSAGE_CONTENT_MAX} characters (that's ${text.length}).`,
				);
			// a plain message keeps its buttons as they are
			await ctx.discord.editText(m.channelId, m.id, raw(text));
		}
		return reply(raw("Edited!"), {
			visibility: "private",
			tone: "success",
		});
	},
});

/**
 * The Edit modal, with the message's text, or its design code if it's a fancy message;
 * the editor on the website makes a message fancy. Permissions are checked by the caller.
 */
export function editor(m: FetchedMessage): Response {
	let value: string;
	let design: Design;
	// the bot's own rows (role buttons, Close) are blocks: the bot keeps them as they are
	const posted = postedDesign(m);
	if (m.layout) {
		if (typeof posted === "string")
			return fail(
				raw(`I can't open that message as a design: ${posted}`),
			);
		design = posted;
		value = designCode(posted);
	} else {
		if (m.content.length > MODAL_TEXT_MAX)
			return fail(
				`That message has ${m.content.length} characters, more than the editor holds (${MODAL_TEXT_MAX}).`,
			);
		design = typeof posted === "string" ? starterDesign(m.content) : posted;
		value = m.content;
	}
	return openModal(
		modal({
			title: "Edit message",
			customId: editRoute.id(m.channelId, m.id),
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
						...(value && value.length <= MODAL_TEXT_MAX
							? { value }
							: {}),
					}),
				}),
				modalText(raw(designHint(m.content, design))),
			],
		}),
	);
}

/**
 * editmsg/updatemsg as text commands: a button that opens the editor (modals only open
 * from an interaction).
 */
export function offerEditor(ctx: Ctx, m: FetchedMessage, note = ""): Response {
	return reply(
		message(raw(`${note}Press **Edit** to edit ${messageUrl(ctx, m)}`), [
			[
				button({
					label: "Edit",
					style: "primary",
					customId: editRoute.id(m.channelId, m.id),
				}),
			],
		]),
	);
}
