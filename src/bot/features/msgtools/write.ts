// Send: the form where a member writes a message for the bot to post in one or more
// channels (this one chosen to start with), as text or a design code, and the route of its
// Write button and submit (`SENDMSG`, which Write buttons posted before still carry).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import type { ChannelId } from "../../../lib/snowflake";
import { humanList } from "../../../lib/text";
import {
	cantPostIn,
	designHint,
	designLayout,
	fail,
	labelled,
	modal,
	modalText,
	openModal,
	presserCantPostIn,
	raw,
	readBox,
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
			title: "Send a message",
			customId: sendRoute.id(),
			items: [
				labelled({
					label: "Channels",
					description: "I post it in each one.",
					key: "channels",
					input: selectInput({
						type: "channelSelect",
						channelTypes: [ChannelType.GuildText],
						max: MAX_SELECT_OPTIONS,
						defaults: [ctx.channelId],
					}),
				}),
				messageField(),
				modalText(designHint(ctx.t, "", undefined)),
			],
		}),
	);
}

/**
 * The Send and Edit forms' field: text or a design code, holding `value` (the message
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

/** Why the runner can't have the bot post in `channel`, as a sentence without its stop. */
function cantSendIn(ctx: Ctx, channel: ChannelId): string | undefined {
	const refused = presserCantPostIn(ctx, channel);
	if (refused) return refused.markdown;
	if (!runnerHasIn(ctx, channel, P.ManageMessages))
		return `You need **Manage Messages** in <#${channel}> to have me post there`;
	return cantPostIn(ctx, channel)?.markdown;
}

/**
 * Posts `view` in each of `channels` it may go to; the answer says where it went, and why
 * not where it didn't. It never pings.
 */
export async function sendTo(
	ctx: Ctx,
	channels: readonly ChannelId[],
	view: View,
	visibility: "public" | "private",
): Promise<Response> {
	const sent: string[] = [];
	const problems: string[] = [];
	for (const c of channels) {
		const refused = cantSendIn(ctx, c);
		if (refused) {
			problems.push(refused + ".");
			continue;
		}
		try {
			await ctx.discord.send(c, view);
			sent.push(`<#${c}>`);
		} catch {
			// most likely the channel's own permissions for me
			problems.push(
				`I couldn't post in <#${c}>: check that I can View Channel and Send Messages there.`,
			);
		}
	}
	const done = sent.length ? `Sent in ${humanList(sent, "and")}.` : "";
	if (!problems.length)
		return reply(raw(done), { visibility, tone: "success" });
	if (!sent.length) return fail(raw(problems.join("\n")));
	return reply(raw([done, ...problems].join("\n")), {
		visibility,
		tone: "warning",
	});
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
		if (!text.trim()) return fail("The message is empty.");
		const channels = ctx.input?.fields.has("channels")
			? ctx.input.channels("channels")
			: [ctx.channelId];
		if (!channels.length) return fail("Choose a channel to send it in.");
		const box = readBox(ctx.t, text);
		if ("problem" in box) return fail(box.problem);
		if (!box.design && text.length > MAX_CONTENT)
			return fail(
				`A message can have at most ${MAX_CONTENT} characters (that's ${text.length}).`,
			);
		return await sendTo(
			ctx,
			channels,
			box.design
				? designLayout(box.design, (t) => raw(t))
				: { text: raw(text) },
			"private",
		);
	},
});
