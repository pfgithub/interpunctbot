// Reminders: a DM with your message after the time you choose.
//
// remindme and /remindme: the text form links to the command's message, needs fun on and
// allows an empty message; the slash form answers only you and ignores fun.
//
// The confirmation has Cancel reminder, the undo (plans/ux-style.md rule 10). The DM is a
// card: what to be reminded of, where and when it was set, and a link back to the message or
// channel.
//
// A reminder is a timed event (kind send_pm, as reminders were always counted): one a
// minute or more ahead is a row in timed_events and survives restarts. Its key names the
// member and when it was set, so Cancel reminder finds that one reminder.

import {
	number,
	object,
	snowflake,
	string,
	type Infer,
} from "../../../db/stored-json";
import type { UserId } from "../../../lib/snowflake";
import {
	arg,
	button,
	command,
	container,
	fail,
	layout,
	MAX_CONTENT,
	MAX_LAYOUT_TEXT,
	onlyFor,
	raw,
	reply,
	route,
	row,
	textBlock,
	timedEvent,
	update,
	type BackgroundCtx,
	type GuildCtx,
	type Response,
	funOn,
} from "../../framework";
import { MINUTE } from "../../../lib/time-units";

/** A reminder sent this late (the bot was offline when it was due) says so. */
const LATE_NOTE_AFTER_MS = 5 * MINUTE;

const REMINDER = object(
	{
		user_id: snowflake.user,
		/** the whole DM as text: what reminders set before the card had */
		message: string,
	},
	{
		/** what to be reminded of, as typed (may be empty) */
		text: string,
		/** the message it was set from, or its channel */
		link: string,
		channel_id: snowflake.channel,
		/** when it was set (ms) */
		set_at: number,
	},
);
type Reminder = Infer<typeof REMINDER>;

/** Each line of the text as a quote. */
const quoted = (text: string) =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

const stamp = (ms: number, style = "") =>
	`<t:${Math.floor(ms / 1000)}${style && ":" + style}>`;

/** The DM: a card, or the text reminders set before the card were stored with. */
function reminderDm(r: Reminder, due: number, now: number) {
	const late =
		now - due >= LATE_NOTE_AFTER_MS
			? `\n-# Sent late: this reminder was due ${stamp(due, "R")}, while the bot was offline.`
			: "";
	if (r.text === undefined || r.link === undefined) {
		const noted = r.message + late;
		return { text: raw(noted.length <= MAX_CONTENT ? noted : r.message) };
	}
	const where = r.channel_id ? ` in <#${r.channel_id}>` : "";
	const when = r.set_at === undefined ? "" : ` ${stamp(r.set_at, "R")}`;
	const head = "## ⏰ Reminder\n";
	const foot = `\n-# You set it${when}${where}.${late}`;
	const body = r.text.trim()
		? quoted(r.text).slice(0, MAX_LAYOUT_TEXT - head.length - foot.length)
		: "-# (no message)";
	return layout([
		container({}, [
			textBlock(raw(head + body + foot)),
			row(
				button({
					// the text form links the message; the slash form, which has none, the channel
					label: /\/channels\/\d+\/\d+\/\d+$/.test(r.link)
						? "Go to the message"
						: "Go to the channel",
					url: r.link,
				}),
			),
		]),
	]);
}

export const reminder = timedEvent<Reminder>({
	kind: "send_pm",
	parse: (data) => REMINDER(data, "reminder", []),
	async run(ctx: BackgroundCtx, r, { due }) {
		await ctx.discord.dm(r.user_id, reminderDm(r, due, ctx.now()));
	},
});

/** The key of a member's reminder set at `setAt` (base 36): what Cancel reminder cancels. */
const reminderKey = (userId: string, setAt: string) =>
	`REMINDME:${userId}:${setAt}`;

/** Cancel reminder: `<user>|<when it was set, base 36>`. Only that member may press it. */
export const cancelReminder = route({
	prefix: "REMINDCANCEL",
	requires: { guild: true },
	parse: ([user, setAt]) =>
		user && setAt ? { user: user as UserId, setAt } : undefined,
	async handle(ctx, { user, setAt }): Promise<Response> {
		if (ctx.user.id !== user)
			return fail(onlyFor(ctx.t, user, "cancel this reminder"));
		const key = reminderKey(user, setAt);
		if (!(await ctx.isScheduled(key)))
			return update(
				layout([textBlock(raw("-# This reminder was sent already."))]),
			);
		await ctx.cancelScheduled(key);
		return update(
			layout([
				textBlock(
					raw(
						"Reminder canceled. I won't send it. To remind yourself at another time, set a new one.",
					),
				),
			]),
		);
	},
});

/**
 * Schedules the reminder and answers with when it comes and Cancel reminder.
 * `link`: the message it's about, or the channel.
 */
async function setReminder(
	ctx: GuildCtx,
	inMs: number,
	r: { text: string; link: string; message: string },
	visibility: "public" | "private",
): Promise<Response> {
	const now = ctx.now();
	const setAt = now.toString(36);
	await ctx.schedule(
		reminder,
		{
			user_id: ctx.user.id,
			message: r.message,
			text: r.text,
			link: r.link,
			channel_id: ctx.channelId,
			set_at: now,
		},
		{ in: inMs, key: reminderKey(ctx.user.id, setAt) },
	);
	const at = now + inMs;
	return reply(
		layout([
			textBlock(
				raw(`⏰ I'll DM you ${stamp(at, "R")}, on ${stamp(at, "f")}.`),
			),
			row(
				button({
					label: "Cancel reminder",
					style: "secondary",
					customId: cancelReminder.id(ctx.user.id, setAt),
				}),
			),
		]),
		{ visibility },
	);
}

const channelLink = (ctx: GuildCtx) =>
	`https://discord.com/channels/${ctx.guild.id}/${ctx.channelId}`;

export const remindme = command({
	name: "remindme",
	docs: {
		args: { when: "time", message: { optional: true } },
		path: "/help/fun/remindme",
		description:
			"Get a DM from inter·punct with your message after the time you choose.",
		extendedDescription: `It works only in a server. Press Cancel reminder on the confirmation to cancel it. The slash form works even when fun is turned off; the text form doesn't.
- Slash form: the confirmation is shown only to you.
- Text form: the reminder links back to your message, and the message is optional.

The reminder is a DM with your message, when and where you set it, and a link back. Reminders a minute or more ahead survive restarts. A reminder that comes due while {Interpunct} is offline is sent late, with a note saying so.

{Heading|Common problems}
- "Usage: …remindme <time> [message]" (text form) or "error in argument [missing number]" (slash) → Give the time as a number and a unit, like 1h 10m.
- No DM arrived → Allow DMs from server members in a server you share with {Interpunct}.`,
		examples: ["remindme 1d stretch"],
	},
	args: {
		when: arg.duration({
			description: "How long from now, like 10m, 2h or 1d 12h",
		}),
		message: arg.words({
			description:
				"What to remind you about (required in the slash form)",
		}),
	},
	// timed events belong to a server (error reports, data deletion)
	requires: { guild: true },
	text: { requires: { ...funOn, textOnly: true, guild: true } },
	async run(ctx, { when, message }) {
		const link = ctx.textMessage
			? `${channelLink(ctx)}/${ctx.textMessage.id}`
			: channelLink(ctx);
		const text = ctx.textMessage
			? `Reminder: ${link}\n${quoted(message)}`
			: `Reminder in <#${ctx.channelId}> from <t:${Math.floor(ctx.now() / 1000)}>:\n${quoted(message)}`;
		return await setReminder(
			ctx,
			when,
			{ text: message, link, message: text },
			ctx.surface === "text" ? "public" : "private",
		);
	},
});
