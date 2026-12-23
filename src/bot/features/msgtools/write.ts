// Send: the form where a member writes a message for the bot to post in one or more
// channels (this one chosen to start with), as text or a design code, and the route of its
// Write button and submit (`SENDMSG`, which Write buttons posted before still carry). When
// some channels refused the message, the answer has Keep editing: the form again with the
// message and those channels chosen (an element, which keeps the message's text).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type { ChannelId, MessageId } from "../../../lib/snowflake";
import {
	button,
	cantPostIn,
	element,
	emojiText,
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
	type LegacyMessage,
	type Modal,
	type ModalItem,
	type Row,
	textOf,
	type Response,
	type View,
	MAX_CONTENT,
	MAX_MODAL_TEXT,
	MAX_SELECT_OPTIONS,
} from "../../framework";

/** Who may send: Manage Messages, checked again in each channel chosen. */
export const sending: InServer = { guild: true, runner: ["manage_messages"] };

/** The Send form's fields: the channels chosen to start with, and the message, if any. */
function sendItems(
	ctx: Ctx,
	channels: readonly ChannelId[],
	text?: string,
): ModalItem[] {
	return [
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
				defaults: [...channels],
			}),
		}),
		messageField(ctx.t, text),
		modalText(designHint(ctx.t, "", undefined)),
	];
}

/** The Send form: the channels (this one to start with), and the message or a design code. */
export function writer(ctx: Ctx): Response {
	return openModal(
		modal({
			title: ctx.t.msgtools.send.title,
			customId: sendRoute.id(),
			items: sendItems(ctx, [ctx.channelId]),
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

/** Why the runner can't have the bot post in `channel`, as a sentence. */
function cantSendIn(ctx: Ctx, channel: ChannelId): Text | undefined {
	if (!runnerHasIn(ctx, channel, P.ManageMessages))
		return ctx.t.framework.requires.youNeedIn(
			ctx.t.framework.requires.permissions.manage_messages,
			channelMention(channel),
			ctx.t.msgtools.send.postThere,
		);
	// the framework's reasons are sentences without their full stop
	const refused = presserCantPostIn(ctx, channel) ?? cantPostIn(ctx, channel);
	return refused && ctx.t.msgtools.send.refused(refused);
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
 * link to each, and why not where it didn't, with Keep editing for those (`text`: the
 * message as written, for the form). It never pings.
 */
export async function sendTo(
	ctx: Ctx,
	channels: readonly ChannelId[],
	view: View,
	visibility: "public" | "private",
	text: string,
): Promise<Response> {
	const sent: { channel: ChannelId; id: MessageId }[] = [];
	const failed: ChannelId[] = [];
	const problems: Text[] = [];
	for (const c of channels) {
		const refused = cantSendIn(ctx, c);
		if (refused) {
			problems.push(refused);
			failed.push(c);
			continue;
		}
		try {
			const { id } = await ctx.discord.send(c, view);
			sent.push({ channel: c, id });
		} catch {
			// most likely the channel's own permissions for the bot
			problems.push(ctx.t.msgtools.send.couldNotPost(channelMention(c)));
			failed.push(c);
		}
	}
	const links = goToButtons(ctx, sent);
	if (!failed.length)
		return reply(
			message(
				ctx.t.msgtools.send.sentIn(
					sent.map((p) => channelMention(p.channel)),
				),
				links,
			),
			{ visibility, tone: "success" },
		);
	const lines = sent.length
		? [
				ctx.t.msgtools.send.sentInBut(
					emojiText("warning"),
					sent.map((p) => channelMention(p.channel)),
				),
				...problems,
			]
		: [ctx.t.msgtools.send.sentNowhere(emojiText("error")), ...problems];
	return await sendAgain.create(
		ctx,
		{ text, failed },
		{
			visibility,
			first: () =>
				({
					text: joinText(lines, "\n"),
					rows: withKeepEditing(ctx, links),
				}) satisfies LegacyMessage<AgainMsg>,
		},
	);
}

type AgainMsg = { t: "edit" };

/** Keep editing: the Send form again. */
const keepEditing = (ctx: Ctx) =>
	button<AgainMsg>({
		label: ctx.t.msgtools.send.keepEditing,
		emoji: "✏️",
		style: "primary",
		on: { t: "edit" },
	});

/**
 * The links' rows with Keep editing first in the last one, or in a row of its own: a send
 * that refused a channel posted in at most 24, so the rows have room.
 */
function withKeepEditing(
	ctx: Ctx,
	links: ReturnType<typeof goToButtons>,
): Row<AgainMsg>[] {
	const last = links.at(-1);
	if (last && last.length < ROW_BUTTONS)
		return [...links.slice(0, -1), [keepEditing(ctx), ...last]];
	return [[keepEditing(ctx)], ...links];
}

/** The Send form again, with the message and the channels that refused it chosen. */
export const sendAgain = element<
	{ text: string; failed: ChannelId[] },
	AgainMsg,
	InServer
>({
	kind: "SEND_AGAIN",
	requires: sending,
	encode: () => ["e"],
	decode: ([tag]) => (tag === "e" ? { t: "edit" } : undefined),
	// drawn again only by a press that can't act: Keep editing alone
	render: (_, ctx) =>
		({
			text: textOf(ctx.t.msgtools.send.keepEditingAbout),
			rows: [[keepEditing(ctx)]],
		}) satisfies LegacyMessage<AgainMsg>,
	async update(state, _msg, ctx) {
		if (!ctx.input?.fields.has("value"))
			return {
				modal: modal<AgainMsg>({
					title: ctx.t.msgtools.send.title,
					items: sendItems(ctx, state.failed, state.text),
					on: { t: "edit" },
				}) satisfies Modal<AgainMsg>,
			};
		return { response: await submitted(ctx, ctx.input.text("value")) };
	},
});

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
		return await submitted(ctx, ctx.input?.text("value") ?? value ?? "");
	},
});

/** A Send form sent: the message posted in the channels chosen, or why not. */
async function submitted(ctx: Ctx, text: string): Promise<Response> {
	{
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
			text,
		);
	}
}
