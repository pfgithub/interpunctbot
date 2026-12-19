// Edit (Apps → interpunct → Edit): the editor for a message the bot sent (a modal with its
// text or design code), who may use it, and the route of its submit and of the Edit buttons
// the old editmsg posted.

import type { ChannelId, MessageId } from "../../../lib/snowflake";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	designCode,
	designHint,
	designLayout,
	fitsLimits,
	fail,
	isDesignCode,
	modal,
	modalText,
	openModal,
	postedDesign,
	postedRows,
	readBox,
	reply,
	route,
	starterDesign,
	textBlock,
	channelMention,
	mention,
	message,
	userMarkdown,
	type Ctx,
	type Design,
	type Layout,
	type FetchedMessage,
	type Response,
	MAX_CONTENT,
	MAX_MODAL_TEXT,
	runnerHasIn,
	Plain,
} from "../../framework";
import { goToButtons, messageField } from "./write";

/** The message is the bot's and the user has Manage Messages in its channel. */
export function canEdit(ctx: Ctx, m: FetchedMessage): boolean {
	return editRefusal(ctx, m) === undefined;
}

/** Why the user can't edit `m`, or undefined if they can. */
export function editRefusal(ctx: Ctx, m: FetchedMessage): Response | undefined {
	if (m.authorId !== ctx.guilds.botUserId)
		return fail(
			ctx.t.msgtools.edit.notMine(
				mention({ user: m.authorId, ping: false }),
			),
		);
	if (!runnerHasIn(ctx, m.channelId, P.ManageMessages))
		return fail(
			ctx.t.msgtools.edit.needPermission(channelMention(m.channelId)),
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
	// the ids the bot put in its own custom_id
	parse: ([channelId, messageId, value]) =>
		channelId && messageId
			? {
					channelId: channelId as ChannelId,
					messageId: messageId as MessageId,
					value,
				}
			: undefined,
	async handle(ctx, { channelId, messageId, value }) {
		const m = await ctx.discord.fetchMessage(channelId, messageId);
		if (!m) return fail(ctx.t.msgtools.edit.gone);
		const refused = editRefusal(ctx, m);
		if (refused) return refused;
		if (ctx.surface !== "modal") return editor(ctx, m);
		const text = ctx.input?.text("value") ?? value ?? "";
		if (isDesignCode(text) || m.layout) {
			// the bot's own rows (role buttons, a ticket's Close and rank menu) stay as they
			// were, where the design's blocks for them are
			const kept = postedRows(m);
			const box = readBox(ctx.t, text, (t) => t, ["row"]);
			if ("problem" in box) return fail(box.problem);
			// a fancy message can't go back to plain: plain text goes in a layout
			const view: Layout = box.design
				? designLayout(box.design, userMarkdown, { row: kept })
				: { layout: [textBlock(userMarkdown(text)), ...kept] };
			if (!fitsLimits(view))
				return fail(ctx.t.msgtools.edit.tooManyParts);
			await ctx.discord.edit(m.channelId, m.id, view);
		} else {
			if (text.length > MAX_CONTENT)
				return fail(
					ctx.t.msgtools.edit.tooLong(MAX_CONTENT, text.length),
				);
			// a plain message keeps its buttons as they are
			await ctx.discord.editText(m.channelId, m.id, userMarkdown(text));
		}
		return reply(
			message(
				ctx.t.msgtools.edit.edited,
				goToButtons(ctx, [{ channel: m.channelId, id: m.id }]),
			),
			{ visibility: "private", tone: "success" },
		);
	},
});

/**
 * The Edit modal, with the message's text, or its design code if it's a fancy message;
 * the editor on the website makes a message fancy. Permissions are checked by the caller.
 */
export function editor(ctx: Ctx, m: FetchedMessage): Response {
	let value: string;
	let design: Design;
	// the bot's own rows (role buttons, Close) are blocks: the bot keeps them as they are
	const posted = postedDesign(ctx.t, m);
	if (m.layout) {
		if (posted instanceof Plain)
			return fail(ctx.t.msgtools.edit.notADesign(posted));
		design = posted;
		value = designCode(posted);
	} else {
		if (m.content.length > MAX_MODAL_TEXT)
			return fail(
				ctx.t.msgtools.edit.tooLongForEditor(
					m.content.length,
					MAX_MODAL_TEXT,
				),
			);
		design = posted instanceof Plain ? starterDesign(m.content) : posted;
		value = m.content;
	}
	return openModal(
		modal({
			title: ctx.t.msgtools.edit.title,
			customId: editRoute.id(m.channelId, m.id),
			items: [
				messageField(ctx.t, value),
				modalText(designHint(ctx.t, m.content, design)),
			],
		}),
	);
}
