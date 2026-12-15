// Saved replies from the message menu (right-click or
// long-press a message, Apps → interpunct).
//
// - Save as a saved reply: a moderator who wrote a good answer keeps it, line breaks and
//   all, instead of copying it into `command add`. A form asks its name; its text is the
//   message's, to change if they like.
// - Answer with a saved reply: on a member's question, pick a reply in a form; the bot
//   posts it as a reply to the question, so the member who asked is notified and the
//   channel sees what it answers. Typing `ip!name` answers the moderator instead.

import type { Modal } from "../../framework/message";
import {
	callOf,
	refusedForPermission,
	denial,
	designCode,
	dropBlocks,
	designHint,
	designLayout,
	fail,
	labelled,
	messageAction,
	modalText,
	postedDesign,
	raw,
	reply,
	route,
	storedDesign,
	Text,
	textBlock,
	textInput,
	type Ctx,
	type Design,
	type FetchedMessage,
	type Response,
} from "../../framework";
import { code } from "../../framework/naming";
import { savedRepliesCommand } from "./panel";
import { saveReply, whyNot } from "./save-reply";
import { loadCustomCommands } from "./storage";
import { typedName } from "./texts";

/** Discord's limit for a select's options. */
const MAX_OPTIONS = 25;

const manages = async (ctx: Ctx) =>
	!!ctx.guild &&
	!(await denial(ctx, { guild: true, runner: ["manage_server"] }));

/** The first line of a message, short enough for a form. */
function snippet(text: string, max = 120): string {
	const line = text.split("\n").find((l) => l.trim()) ?? "";
	return line.length > max ? line.slice(0, max - 1) + "…" : line;
}

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

// ---------------------------------------------------------------- save

/**
 * What saving `m` starts the form with: its text, or a fancy message's design code (its own
 * buttons left out). Undefined if there's nothing to save.
 */
function savable(
	m: FetchedMessage,
): { value: string; design?: Design } | undefined {
	if (m.layout) {
		const posted = postedDesign(m);
		if (typeof posted === "string") return undefined;
		// a saved reply has no buttons of the bot's
		const d = dropBlocks(posted);
		if (!d.length) return undefined;
		const value = designCode(d);
		return value.length <= 4000 ? { value, design: d } : undefined;
	}
	const text = m.content.trim() ? m.content.slice(0, 2000) : "";
	return text ? { value: text } : undefined;
}

export const saveAction = messageAction({
	id: "savereply",
	label: "Save as a saved reply",
	async offer(ctx, m) {
		return !!savable(m) && (await manages(ctx));
	},
	async run(ctx, m) {
		const no = await denial(
			ctx,
			{ guild: true, runner: ["manage_server"] },
			"save replies",
		);
		if (no) return fail(no);
		const kept = savable(m);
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
						maxLength: 4000,
						value: kept.value,
					}),
				}),
				modalText(raw(designHint(m.content, kept.design))),
			],
		};
		return { kind: "modal", modal };
	},
});

export const saveRoute = route({
	prefix: "SAVEREPLY",
	requires: { guild: true, runner: ["manage_server"] },
	parse: () => ({}),
	async handle(ctx): Promise<Response> {
		const name = ctx.input?.text("name") ?? "";
		const outcome = await saveReply(ctx, ctx.guild.id, {
			name,
			typed: ctx.input?.text("text") ?? "",
		});
		const editWith = (await callOf(ctx, savedRepliesCommand)).markdown;
		const why = whyNot(outcome, name, editWith);
		if (why) return warn(why);
		const prefix = await ctx.guild.settings.loadPrefix();
		const typed = code(
			typedName(prefix, name.trim().toLowerCase()),
		).markdown;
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

export const answerAction = messageAction({
	id: "answer",
	label: "Answer with a saved reply",
	async offer(ctx, m) {
		return (
			!!ctx.guild &&
			m.authorId !== ctx.guilds.botUserId &&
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
		const quoted = snippet(m.content);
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
				labelled({
					label: "Reply",
					description: "Posted as a reply to their message.",
					key: "reply",
					input: {
						type: "select",
						placeholder: "Choose a reply",
						options: replies.slice(0, MAX_OPTIONS).map((r) => ({
							label: typedName(prefix, r.name).slice(0, 100),
							value: r.name.slice(0, 100),
							description: snippet(r.text, 100) || undefined,
						})),
					},
				}),
			],
		};
		return { kind: "modal", modal };
	},
});

export const answerRoute = route({
	prefix: "ANSWERREPLY",
	requires: { guild: true },
	parse: ([channel, message]) =>
		channel && message ? { channel, message } : undefined,
	async handle(ctx, { channel, message }): Promise<Response> {
		const name = ctx.input?.chosen("reply")[0];
		const chosen = (await repliesOf(ctx.guild.id)).find(
			(r) => r.name === name,
		);
		if (!chosen) return warn("That reply was removed meanwhile.");
		const prefix = await ctx.guild.settings.loadPrefix();
		// the reply notifies the member who asked; nothing in the text pings
		const quiet = (t: string) =>
			new Text(t, { users: [], roles: [], everyone: false });
		const by = `-# Answered by <@${ctx.user.id}> with ${code(typedName(prefix, chosen.name)).markdown}`;
		try {
			await ctx.discord.send(
				channel,
				chosen.design
					? {
							layout: [
								...designLayout(chosen.design, quiet).layout,
								textBlock(quiet(by)),
							],
							replyTo: message,
							replyPing: true,
						}
					: {
							text: quiet(`${chosen.text}\n${by}`),
							replyTo: message,
							replyPing: true,
						},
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
