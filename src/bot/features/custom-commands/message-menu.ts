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
	code,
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
	refusedForPermission,
	reply,
	type Response,
	route,
	storedDesign,
	textBlock,
	textInput,
	typedCommand,
	warning,
	joinText,
	mention,
	userMarkdown,
	userPlain,
	type Catalog,
	type Text,
	MAX_SELECT_OPTION_TEXT,
	type View,
	Plain,
} from "../../framework";
import { savedRepliesCommand } from "./panel";
import { replyName, saveReply, whyNot } from "./save-reply";
import { loadCustomCommands } from "./storage";
import { firstLine, truncate } from "../../../lib/text";
import { hasPermissions } from "../../../lib/permissions";
import type { ChannelId } from "../../../lib/snowflake";
import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { markdownOf } from "../../framework";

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
		if (posted instanceof Plain) return undefined;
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
	label: (t) => t.customCommands.menu.save,
	async offer(ctx, m) {
		return !!savable(ctx.t, m) && (await manages(ctx));
	},
	async run(ctx, m) {
		const menu = ctx.t.customCommands.menu;
		const no = await denial(ctx, manageServer, menu.saveReplies);
		if (no) return fail(no);
		const kept = savable(ctx.t, m);
		if (!kept) return fail(menu.noText);
		const modal: Modal = {
			title: menu.save,
			keepDraft: false,
			customId: saveRoute.id(),
			items: [
				labelled({
					label: menu.name,
					description: menu.nameAbout,
					key: "name",
					input: textInput({
						maxLength: 32,
						placeholder: ctx.t.customCommands.panel.sampleName,
					}),
				}),
				labelled({
					label: menu.reply,
					description: kept.design
						? menu.designAbout
						: menu.textAbout,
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
		const editWith = await callOf(ctx, savedRepliesCommand);
		const why = whyNot(ctx.t, outcome, name, editWith);
		if (why) return warning(why);
		const prefix = await ctx.guild.settings.loadPrefix();
		const typed = code(typedCommand(prefix, replyName(name)));
		return reply(ctx.t.customCommands.menu.saved(typed, editWith), {
			visibility: "private",
			tone: "success",
		});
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
	label: (t) => t.customCommands.menu.answer,
	async offer(ctx, m) {
		return (
			!!ctx.guild &&
			m.authorId !== ctx.guilds.botUserId &&
			canSendIn(ctx, m.channelId) &&
			(await repliesOf(ctx.guild.id)).length > 0
		);
	},
	async run(ctx, m: FetchedMessage) {
		const menu = ctx.t.customCommands.menu;
		// offered only in servers, and its button is on the menu's answer there
		if (!ctx.guild) throw new Error("answer outside a server");
		const replies = await repliesOf(ctx.guild.id);
		if (!replies.length)
			return fail(menu.noReplies(await callOf(ctx, savedRepliesCommand)));
		const prefix = await ctx.guild.settings.loadPrefix();
		const quoted = firstLine(m.content);
		const modal: Modal = {
			title: menu.answer,
			keepDraft: false,
			customId: answerRoute.id(m.channelId, m.id),
			items: [
				modalText(
					menu.asked(
						mention({ user: m.authorId, ping: false }),
						quoted ? userMarkdown(quoted) : undefined,
					),
				),
				replies.length <= MAX_SELECT_OPTIONS
					? labelled({
							label: menu.reply,
							description: menu.postedAsReply,
							key: "reply",
							input: {
								type: "select",
								placeholder: menu.chooseReply,
								options: replies.map((r) => ({
									label: userPlain(
										typedCommand(prefix, r.name).slice(
											0,
											100,
										),
									),
									value: r.name.slice(
										0,
										MAX_SELECT_OPTION_TEXT,
									),
									description:
										userPlain(firstLine(r.text, 100)) ||
										undefined,
								})),
							},
						})
					: // more than a select holds: the reply's name, typed
						labelled({
							label: menu.reply,
							description: menu.byName(replies.length),
							key: "name",
							input: textInput({
								maxLength: 60,
								placeholder: userPlain(
									typedCommand(prefix, replies[0]!.name),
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
function fitBefore(text: string, after: Text): string {
	const room = MAX_CONTENT - markdownOf(after).length - 1;
	return truncate(text, room);
}

/**
 * A saved reply as an answer to `question`: a reply to it that notifies its author, with
 * "Answered by @member with `ip!name`" under it. Nothing in the text pings. Answer with a
 * saved reply and `ip!name` typed as a reply to the question both post this.
 */
export function answerView(
	t: Catalog,
	chosen: { name: string; text: string; design: Design | undefined },
	at: { prefix: string; by: string; question: string },
): View {
	// nothing in it pings: the mention and the server's text are quiet
	const by = t.customCommands.menu.answeredBy(
		mention({ user: at.by, ping: false }),
		code(typedCommand(at.prefix, chosen.name)),
	);
	return chosen.design
		? {
				layout: [
					...designLayout(chosen.design, userMarkdown).layout,
					textBlock(by),
				],
				replyTo: at.question,
				replyPing: true,
			}
		: {
				text: joinText(
					[userMarkdown(fitBefore(chosen.text, by)), by],
					"\n",
				),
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
					? ctx.t.customCommands.menu.noSuchReply
					: ctx.t.customCommands.menu.removed,
			);
		if (!canSendIn(ctx, channel))
			return fail(ctx.t.customCommands.menu.needSend);
		try {
			await ctx.discord.send(
				channel,
				answerView(ctx.guildT, chosen, {
					prefix,
					by: ctx.user.id,
					question: message,
				}),
			);
		} catch (e) {
			// Discord refused: the bot can't send there. Anything else is reported.
			if (!refusedForPermission(e)) throw e;
			return fail(ctx.t.customCommands.menu.cantReply);
		}
		return reply(ctx.t.customCommands.menu.answered, {
			visibility: "private",
		});
	},
});
