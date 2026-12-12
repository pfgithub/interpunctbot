// UX PROPOSAL (branch only): saved replies from the message menu (right-click or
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
	denial,
	fail,
	labelled,
	messageAction,
	modalText,
	raw,
	reply,
	route,
	Text,
	textInput,
	type Ctx,
	type FetchedMessage,
	type Response,
} from "../../framework";
import { saveReply, whyNot } from "./replies";
import { customCommands } from "./storage";

/** Discord's limit for a select's options. */
const MAX_OPTIONS = 25;

const manages = async (ctx: Ctx) =>
	!!ctx.guild &&
	!(await denial(ctx, { guild: true, runner: ["manage_bot"] }));

/** The first line of a message, short enough for a form. */
function snippet(text: string, max = 120): string {
	const line = text.split("\n").find((l) => l.trim()) ?? "";
	return line.length > max ? line.slice(0, max - 1) + "…" : line;
}

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

// ---------------------------------------------------------------- save

export const saveAction = messageAction({
	id: "savereply",
	label: "Save as a saved reply",
	async offer(ctx, m) {
		return !!m.content.trim() && (await manages(ctx));
	},
	async run(ctx, m) {
		if (!(await manages(ctx)))
			return fail(
				"You need the **Manage Server** permission or the bot manager role to save replies.",
			);
		if (!m.content.trim()) return fail("That message has no text to save.");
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
					description:
						"The message's text. Mentions in it don't ping.",
					key: "text",
					input: textInput({
						style: "paragraph",
						maxLength: 2000,
						value: m.content.slice(0, 2000),
					}),
				}),
			],
		};
		return { kind: "modal", modal };
	},
});

export const saveRoute = route({
	prefix: "SAVEREPLY",
	requires: { guild: true, runner: ["manage_bot"] },
	parse: () => ({}),
	async handle(ctx): Promise<Response> {
		const name = ctx.input?.text("name") ?? "";
		const outcome = await saveReply(ctx, ctx.guild!.id, {
			name,
			text: ctx.input?.text("text") ?? "",
		});
		const why = whyNot(outcome, name);
		if (why) return warn(why);
		const prefix = await ctx.guild!.settings.getPrefix();
		const typed = "`" + prefix + name.trim().toLowerCase() + "`";
		return reply(
			raw(
				`Saved ${typed}. Anyone can type it; to answer someone with it, open the menu on their message: Apps → interpunct → **Answer with a saved reply**. Change it with \`/command\`.`,
			),
			{ visibility: "private", tone: "success" },
		);
	},
});

// ---------------------------------------------------------------- answer

/** The server's saved replies (text custom commands), by name. */
async function repliesOf(guildId: string) {
	return Object.entries(await customCommands(guildId))
		.flatMap(([name, c]) =>
			c.type === "command" ? [{ name, text: c.text }] : [],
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
				"This server has no saved replies. Add them with `/command`.",
			);
		const prefix = await ctx.guild.settings.getPrefix();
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
							label: (prefix + r.name).slice(0, 100),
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
		const chosen = (await repliesOf(ctx.guild!.id)).find(
			(r) => r.name === name,
		);
		if (!chosen) return warn("That reply was removed meanwhile.");
		const prefix = await ctx.guild!.settings.getPrefix();
		// the reply notifies the member who asked; nothing in the text pings
		const text = new Text(
			`${chosen.text}\n-# Answered by <@${ctx.user.id}> with \`${prefix}${chosen.name}\``,
			{ users: [], roles: [], everyone: false },
		);
		try {
			await ctx.discord.send(channel, {
				text,
				replyTo: message,
				replyPing: true,
			});
		} catch {
			return fail(
				"I couldn't reply there: I can't send messages in that channel.",
			);
		}
		return reply(raw("Answered."), { visibility: "private" });
	},
});
