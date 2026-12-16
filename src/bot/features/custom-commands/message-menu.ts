// Saved replies from the message menu (right-click or
// long-press a message, Apps → interpunct).
//
// - Save as a saved reply: a moderator who wrote a good answer keeps it, line breaks and
//   all, instead of copying it into the panel's Add a reply. A form asks its name; its
//   text is the message's, to change if they like.
// - Answer with a saved reply: on a member's question, pick a reply in a form; the bot
//   posts it as a reply to the question, so the member who asked is notified and the
//   channel sees what it answers. Typing `ip!name` answers the moderator instead.

import {
	inlineCode,
	callOf,
	type Ctx,
	denial,
	type Design,
	designCode,
	designHint,
	designLayout,
	dropBlocks,
	fail,
	type FetchedMessage,
	labelled,
	manageServer,
	MAX_CONTENT,
	MAX_MODAL_TEXT,
	MAX_SELECT_OPTIONS,
	messageAction,
	type Modal,
	modalText,
	postedDesign,
	raw,
	refusedForPermission,
	reply,
	type Response,
	route,
	storedDesign,
	Text,
	textBlock,
	textInput,
	typedCommand,
	warning,
	MAX_SELECT_OPTION_TEXT,
	type View,
	type Catalog,
} from "../../framework";
import { savedRepliesCommand } from "./panel";
import { replyName, saveReply, whyNot } from "./save-reply";
import { loadCustomCommands } from "./storage";
import { firstLine, truncate } from "../../../lib/text";
import { hasPermissions } from "../../../lib/permissions";
import type { ChannelId } from "../../../lib/snowflake";
import { PermissionFlagsBits as P } from "discord-api-types/v10";

const manages = async (ctx: Ctx) =>
	!!ctx.guild && !(await denial(ctx, manageServer));

// ---------------------------------------------------------------- save

/**
 * What saving `m` starts the form with: its text, or a fancy message's design code (its own
 * buttons left out). Undefined if there's nothing to save.
 */
function savable(
	t: Catalog,
	m: FetchedMessage,
): { value: string; design?: Design } | undefined {
	if (m.layout) {
		const posted = postedDesign(t, m);
		if (typeof posted === "string") return undefined;
		// a saved reply has no buttons of the bot's
		const d = dropBlocks(posted);
		if (!d.length) return undefined;
		const value = designCode(d);
		return value.length <= MAX_MODAL_TEXT
			? { value, design: d }
			: undefined;
	}
	const text = m.content.trim() ? m.content.slice(0, MAX_CONTENT) : "";
	return text ? { value: text } : undefined;
}

export const saveAction = messageAction({
	id: "savereply",
	label: "Save as a saved reply",
	async offer(ctx, m) {
		return !!savable(ctx.t, m) && (await manages(ctx));
	},
	async run(ctx, m) {
		const no = await denial(ctx, manageServer, "save replies");
		if (no) return fail(no);
		const kept = savable(ctx.t, m);
		if (!kept) return fail("That message has no text to save.");
		const modal: Modal = {
			title: "Save as a saved reply",
			keepDraft: false,
			customId: saveRoute.id(),
			items: [
				labelled({
					label: "Name",
					description:
						"Members type it after the prefix, like ip!rules.",
					key: "name",
					input: textInput({ maxLength: 32, placeholder: "rules" }),
				}),
				labelled({
					label: "Reply",
					description: kept.design
						? "The message's design code. Mentions in it don't ping."
						: "The message's text. Mentions in it don't ping.",
					key: "text",
					input: textInput({
						style: "paragraph",
						maxLength: MAX_MODAL_TEXT,
						value: kept.value,
					}),
				}),
				modalText(designHint(ctx.t, m.content, kept.design)),
			],
		};
		return { kind: "modal", modal };
	},
});

export const saveRoute = route({
	prefix: "SAVEREPLY",
	requires: manageServer,
	parse: () => ({}),
	async handle(ctx): Promise<Response> {
		const name = ctx.input?.text("name") ?? "";
		const outcome = await saveReply(ctx, ctx.guild.id, {
			name,
			typed: ctx.input?.text("text") ?? "",
		});
		const editWith = (await callOf(ctx, savedRepliesCommand)).markdown;
		const why = whyNot(outcome, name, editWith);
		if (why) return warning(why);
		const prefix = await ctx.guild.settings.loadPrefix();
		const typed = inlineCode(typedCommand(prefix, replyName(name)));
		return reply(
			raw(
				`Saved ${typed}. Anyone can type it; to answer someone with it, open the menu on their message: Apps → interpunct → **Answer with a saved reply**. Change it with ${editWith}.`,
			),
			{ visibility: "private", tone: "success" },
		);
	},
});

// ---------------------------------------------------------------- answer

/** The server's saved replies (text custom commands), by name. */
async function repliesOf(guildId: string) {
	return Object.entries(await loadCustomCommands(guildId))
		.flatMap(([name, c]) =>
			c.type === "reply"
				? [{ name, text: c.text, design: storedDesign(c.design) }]
				: [],
		)
		.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Whether the member may send in `channelId` themselves: the answer is the bot's message,
 * but it's posted for them, so it goes only where they could post it.
 */
function canSendIn(ctx: Ctx, channelId: ChannelId): boolean {
	const guildId = ctx.guild?.id;
	if (guildId === undefined) return false;
	return (
		hasPermissions(
			ctx.guilds.permissionsFor(
				guildId,
				channelId,
				ctx.user.id,
				ctx.user.roles,
			),
			P.ViewChannel | P.SendMessages,
		) === true
	);
}

export const answerAction = messageAction({
	id: "answer",
	label: "Answer with a saved reply",
	async offer(ctx, m) {
		return (
			!!ctx.guild &&
			m.authorId !== ctx.guilds.botUserId &&
			canSendIn(ctx, m.channelId) &&
			(await repliesOf(ctx.guild.id)).length > 0
		);
	},
	async run(ctx, m: FetchedMessage) {
		if (!ctx.guild) return fail("Saved replies are for servers.");
		const replies = await repliesOf(ctx.guild.id);
		if (!replies.length)
			return fail(
				`This server has no saved replies. Add them with ${(await callOf(ctx, savedRepliesCommand)).markdown}.`,
			);
		const prefix = await ctx.guild.settings.loadPrefix();
		const quoted = firstLine(m.content);
		const modal: Modal = {
			title: "Answer with a saved reply",
			keepDraft: false,
			customId: answerRoute.id(m.channelId, m.id),
			items: [
				modalText(
					raw(
						`<@${m.authorId}> asked:\n> ${quoted || "*(no text)*"}`,
					),
				),
				replies.length <= MAX_SELECT_OPTIONS
					? labelled({
							label: "Reply",
							description: "Posted as a reply to their message.",
							key: "reply",
							input: {
								type: "select",
								placeholder: "Choose a reply",
								options: replies.map((r) => ({
									label: typedCommand(prefix, r.name).slice(
										0,
										100,
									),
									value: r.name.slice(
										0,
										MAX_SELECT_OPTION_TEXT,
									),
									description:
										firstLine(r.text, 100) || undefined,
								})),
							},
						})
					: // more than a select holds: the reply's name, typed
						labelled({
							label: "Reply",
							description: `Its name, as typed after the prefix. This server has ${replies.length} saved replies; /command lists them.`,
							key: "name",
							input: textInput({
								maxLength: 60,
								placeholder: typedCommand(
									prefix,
									replies[0]!.name,
								),
							}),
						}),
			],
		};
		return { kind: "modal", modal };
	},
});

/** A reply's name as typed in the form: with or without the prefix, in any letter case. */
function typedName(prefix: string, typed: string): string {
	const t = typed.trim();
	return replyName(
		prefix && t.toLowerCase().startsWith(prefix.toLowerCase())
			? t.slice(prefix.length)
			: t,
	);
}

/** `text`, cut to leave room for a line break and `after` in one message. */
function fitBefore(text: string, after: string): string {
	const room = MAX_CONTENT - after.length - 1;
	return truncate(text, room);
}

/**
 * A saved reply as an answer to `question`: a reply to it that notifies its author, with
 * "Answered by @member with `ip!name`" under it. Nothing in the text pings. Answer with a
 * saved reply and `ip!name` typed as a reply to the question both post this.
 */
export function answerView(
	chosen: { name: string; text: string; design: Design | undefined },
	at: { prefix: string; by: string; question: string },
): View {
	const quiet = (t: string) =>
		new Text(t, { users: [], roles: [], everyone: false });
	const by = `-# Answered by <@${at.by}> with ${inlineCode(typedCommand(at.prefix, chosen.name))}`;
	return chosen.design
		? {
				layout: [
					...designLayout(chosen.design, quiet).layout,
					textBlock(quiet(by)),
				],
				replyTo: at.question,
				replyPing: true,
			}
		: {
				text: quiet(`${fitBefore(chosen.text, by)}\n${by}`),
				replyTo: at.question,
				replyPing: true,
			};
}

export const answerRoute = route({
	prefix: "ANSWERREPLY",
	requires: { guild: true },
	// the ids the form's custom_id carries (answerAction made it from the message)
	parse: ([channel, message]) =>
		channel && message
			? { channel: channel as ChannelId, message }
			: undefined,
	async handle(ctx, { channel, message }): Promise<Response> {
		const prefix = await ctx.guild.settings.loadPrefix();
		const typed = ctx.input?.fields.has("name");
		const name = typed
			? typedName(prefix, ctx.input!.text("name"))
			: ctx.input?.chosen("reply")[0];
		const chosen = (await repliesOf(ctx.guild.id)).find(
			(r) => r.name === name,
		);
		if (!chosen)
			return warning(
				typed
					? "There's no saved reply by that name."
					: "That reply was removed meanwhile.",
			);
		if (!canSendIn(ctx, channel))
			return fail(
				raw(
					"You need **Send Messages** in that channel to answer there.",
				),
			);
		try {
			await ctx.discord.send(
				channel,
				answerView(chosen, {
					prefix,
					by: ctx.user.id,
					question: message,
				}),
			);
		} catch (e) {
			// Discord refused: the bot can't send there. Anything else is reported.
			if (!refusedForPermission(e)) throw e;
			return fail(
				"I couldn't reply there: I can't send messages in that channel.",
			);
		}
		return reply(raw("Answered."), { visibility: "private" });
	},
});
