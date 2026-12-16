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
	channelMention,
	command,
	concatText,
	container,
	fail,
	layout,
	MAX_CONTENT,
	MAX_LAYOUT_TEXT,
	onlyFor,
	reply,
	route,
	row,
	textBlock,
	timedEvent,
	update,
	userMarkdown,
	type BackgroundCtx,
	type Catalog,
	type GuildCtx,
	type Response,
	funOn,
} from "../../framework";
import { MINUTE } from "../../../lib/time-units";
import { markdownOf } from "../../framework";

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

/** A time in seconds, as Discord's timestamps take it. */
const seconds = (ms: number) => Math.floor(ms / 1000);

/** The DM: a card, or the text reminders set before the card were stored with. */
function reminderDm(t: Catalog, r: Reminder, due: number, now: number) {
	const tr = t.fun.remindme;
	const late =
		now - due >= LATE_NOTE_AFTER_MS ? tr.late(seconds(due)) : undefined;
	if (r.text === undefined || r.link === undefined) {
		// the stored text, as it was written (markdown)
		const stored = userMarkdown(r.message);
		const noted = late ? concatText(stored, late) : stored;
		return {
			text: markdownOf(noted).length <= MAX_CONTENT ? noted : stored,
		};
	}
	const foot = tr.setIt(
		r.set_at === undefined ? undefined : seconds(r.set_at),
		r.channel_id ? channelMention(r.channel_id) : undefined,
		late ?? "",
	);
	// the card's own text, without the message
	const room =
		MAX_LAYOUT_TEXT - markdownOf(tr.card(userMarkdown(""), foot)).length;
	const body = r.text.trim()
		? // the member's own markdown, as a quote
			userMarkdown(quoted(r.text).slice(0, room))
		: tr.noMessage;
	return layout([
		container({}, [
			textBlock(tr.card(body, foot)),
			row(
				button({
					// the text form links the message; the slash form, which has none, the channel
					label: /\/channels\/\d+\/\d+\/\d+$/.test(r.link)
						? tr.goToMessage
						: tr.goToChannel,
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
		await ctx.discord.dm(r.user_id, reminderDm(ctx.t, r, due, ctx.now()));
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
			return fail(onlyFor(ctx.t, user, ctx.t.fun.remindme.cancelWhat));
		const key = reminderKey(user, setAt);
		if (!(await ctx.isScheduled(key)))
			return update(layout([textBlock(ctx.t.fun.remindme.sentAlready)]));
		await ctx.cancelScheduled(key);
		return update(layout([textBlock(ctx.t.fun.remindme.canceled)]));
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
			textBlock(ctx.t.fun.remindme.set(seconds(at))),
			row(
				button({
					label: ctx.t.fun.remindme.cancel,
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
		args: {
			when: (t) => t.fun.remindme.whenLabel,
			message: { optional: true },
		},
		path: "/help/fun/remindme",
		description: (t) => t.fun.remindme.description,
		extendedDescription: (t) => t.fun.remindme.extendedDescription,
		examples: (t) => t.fun.remindme.examples,
	},
	args: {
		when: arg.duration({
			description: (t) => t.fun.remindme.when,
		}),
		message: arg.words({
			description: (t) => t.fun.remindme.message,
		}),
	},
	// timed events belong to a server (error reports, data deletion)
	requires: { guild: true },
	text: { requires: { ...funOn, textOnly: true, guild: true } },
	async run(ctx, { when, message }) {
		const link = ctx.textMessage
			? `${channelLink(ctx)}/${ctx.textMessage.id}`
			: channelLink(ctx);
		// the member's own markdown, as a quote
		const asQuote = userMarkdown(quoted(message));
		const text = markdownOf(
			ctx.textMessage
				? ctx.t.fun.remindme.stored(link, asQuote)
				: ctx.t.fun.remindme.storedSlash(
						channelMention(ctx.channelId),
						seconds(ctx.now()),
						asQuote,
					),
		);
		return await setReminder(
			ctx,
			when,
			{ text: message, link, message: text },
			ctx.surface === "text" ? "public" : "private",
		);
	},
});
