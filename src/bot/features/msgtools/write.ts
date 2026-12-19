// Send: the form where a member writes a message for the bot to post in one or more
// channels (this one chosen to start with), as text or a design code, and the route of its
// Write button and submit (`SENDMSG`, which Write buttons posted before still carry).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type { ChannelId, MessageId } from "../../../lib/snowflake";
import {
	button,
	cantPostIn,
	message,
	userPlain,
	designHint,
	designLayout,
	fail,
	labelled,
	modal,
	modalText,
	openModal,
	presserCantPostIn,
	readBox,
	channelMention,
	joinText,
	userMarkdown,
	type Catalog,
	type Text,
	reply,
	route,
	runnerHasIn,
	selectInput,
	textInput,
	type Ctx,
	type InServer,
	type ModalItem,
	type Response,
	type View,
	MAX_CONTENT,
	MAX_MODAL_TEXT,
	MAX_SELECT_OPTIONS,
} from "../../framework";

/** Who may send: Manage Messages, checked again in each channel chosen. */
export const sending: InServer = { guild: true, runner: ["manage_messages"] };

/** The Send form: the channels (this one to start with), and the message or a design code. */
export function writer(ctx: Ctx): Response {
	return openModal(
		modal({
			title: ctx.t.msgtools.send.title,
			customId: sendRoute.id(),
			items: [
				labelled({
					label: ctx.t.msgtools.send.channels,
					description: ctx.t.msgtools.send.channelsAbout,
					key: "channels",
					input: selectInput({
						type: "channelSelect",
						channelTypes: [
							ChannelType.GuildText,
							ChannelType.GuildAnnouncement,
						],
						max: MAX_SELECT_OPTIONS,
						defaults: [ctx.channelId],
					}),
				}),
				messageField(ctx.t),
				modalText(designHint(ctx.t, "", undefined)),
			],
		}),
	);
}

/**
 * The Send and Edit forms' field: text or a design code, holding `value` (the message
 * being edited) when it fits.
 */
export function messageField(t: Catalog, value?: string): ModalItem {
	return labelled({
		label: t.msgtools.send.message,
		description: t.msgtools.send.messageAbout,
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

/** Why the runner can't have the bot post in `channel`, as a sentence without its stop. */
function cantSendIn(ctx: Ctx, channel: ChannelId): Text | undefined {
	const refused = presserCantPostIn(ctx, channel);
	if (refused) return refused;
	if (!runnerHasIn(ctx, channel, P.ManageMessages))
		return ctx.t.msgtools.send.needPermission(channelMention(channel));
	return cantPostIn(ctx, channel);
}

/** buttons in a row of a message */
const ROW_BUTTONS = 5;

/**
 * Link buttons to messages the bot posted or edited, five to a row: "Go to message" for
 * one, each one's channel name for more.
 */
export function goToButtons(
	ctx: Ctx,
	posted: readonly { channel: ChannelId; id: MessageId }[],
) {
	const buttons = posted.map((p) => {
		const name = ctx.guilds.channel(p.channel)?.name;
		return button({
			label:
				posted.length > 1 && name !== undefined
					? ctx.t.msgtools.send.goToChannel(userPlain(name))
					: ctx.t.msgtools.send.goTo,
			url: `https://discord.com/channels/${ctx.guild?.id ?? "@me"}/${p.channel}/${p.id}`,
		});
	});
	const rows = [];
	for (let i = 0; i < buttons.length; i += ROW_BUTTONS)
		rows.push(buttons.slice(i, i + ROW_BUTTONS));
	return rows;
}

/**
 * Posts `view` in each of `channels` it may go to; the answer says where it went, with a
 * link to each, and why not where it didn't. It never pings.
 */
export async function sendTo(
	ctx: Ctx,
	channels: readonly ChannelId[],
	view: View,
	visibility: "public" | "private",
): Promise<Response> {
	const sent: { channel: ChannelId; id: MessageId }[] = [];
	const problems: Text[] = [];
	for (const c of channels) {
		const refused = cantSendIn(ctx, c);
		if (refused) {
			problems.push(ctx.t.msgtools.send.refused(refused));
			continue;
		}
		try {
			const { id } = await ctx.discord.send(c, view);
			sent.push({ channel: c, id });
		} catch {
			// most likely the channel's own permissions for me
			problems.push(ctx.t.msgtools.send.couldNotPost(channelMention(c)));
		}
	}
	if (!sent.length) return fail(joinText(problems, "\n"));
	const done = ctx.t.msgtools.send.sentIn(
		sent.map((p) => channelMention(p.channel)),
	);
	return reply(
		message(joinText([done, ...problems], "\n"), goToButtons(ctx, sent)),
		{ visibility, tone: problems.length ? "warning" : "success" },
	);
}

/**
 * The Write button and the Send form (`SENDMSG`); the form's text comes after. Both need
 * Manage Messages; each channel is checked when the form is sent. A form opened before it
 * had channels posts in its own channel.
 */
export const sendRoute = route({
	prefix: "SENDMSG",
	requires: sending,
	parse: ([value]) => ({ value }),
	async handle(ctx: Ctx, { value }) {
		if (ctx.surface !== "modal") return writer(ctx);
		const text = ctx.input?.text("value") ?? value ?? "";
		if (!text.trim()) return fail(ctx.t.msgtools.send.empty);
		const channels = ctx.input?.fields.has("channels")
			? ctx.input.channels("channels")
			: [ctx.channelId];
		// the channel menu is required: Discord sends at least one
		if (!channels.length) throw new Error("Send form without a channel");
		const box = readBox(ctx.t, text);
		if ("problem" in box) return fail(box.problem);
		if (!box.design && text.length > MAX_CONTENT)
			return fail(ctx.t.msgtools.send.tooLong(MAX_CONTENT, text.length));
		return await sendTo(
			ctx,
			channels,
			box.design
				? designLayout(box.design, userMarkdown)
				: { text: userMarkdown(text) },
			"private",
		);
	},
});
