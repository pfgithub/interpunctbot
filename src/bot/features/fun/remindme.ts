// Reminders: a DM with your message after the time you choose.
//
// remindme and /remindme: the text form links to the command's message, needs fun on and
// allows an empty message; the slash form answers only you and ignores fun. Apps → Remind
// me about this on a message asks when (and a note) in a form, and the DM links to it.
//
// The confirmation has Cancel reminder, the undo (plans/ux-style.md rule 10); reminders and
// /reminders list the member's waiting reminders in the server, each with Cancel. The DM is
// a card: what to be reminded of, where and when it was set, a link back to the message or
// channel, and snooze buttons.
//
// A reminder is a timed event (kind send_pm, as reminders were always counted): one a
// minute or more ahead is a row in timed_events and survives restarts. Its key names the
// member and when it was set, so Cancel reminder finds that one reminder.
//
// Snoozing: when the DM is sent, a copy of the reminder waits a day as another timed event
// of the server (kind remind_snooze, which does nothing when it comes), so the reminder's
// text stays with the server's data, and goes with it. A snooze button (in the DM, outside
// the server: its custom_id names the server) takes that copy and schedules it again.

import {
	number,
	object,
	snowflake,
	string,
	type Infer,
} from "../../../db/stored-json";
import type {
	ChannelId,
	GuildId,
	MessageId,
	UserId,
} from "../../../lib/snowflake";
import { firstLine } from "../../../lib/text";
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
	section,
	slashMention,
	textBlock,
	timedEvent,
	update,
	userMarkdown,
	type BackgroundCtx,
	type Catalog,
	type GuildCtx,
	type Response,
	funOn,
	code,
	labelled,
	messageCommand,
	itemCard,
	pageButtons,
	pageOf,
	CARD_PAGE_SIZE,
	radioGroup,
	textInput,
	warning,
	type Modal,
} from "../../framework";
import { durationFromSlash } from "../../framework/duration";
import type { Arg } from "../../framework/args/core";
import { DAY, HOUR, MINUTE } from "../../../lib/time-units";
import { markdownOf } from "../../framework";

/** A reminder sent this late (the bot was offline when it was due) says so. */
const LATE_NOTE_AFTER_MS = 5 * MINUTE;

const REMINDER = object(
	{
		user_id: snowflake.user,
	},
	{
		/** a reminder set before the card: the whole DM as text, in place of the fields below */
		message: string,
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

/** How long a snooze puts a reminder off, by its custom_id part. */
const SNOOZES = new Map([
	["10m", 10 * MINUTE],
	["1h", HOUR],
	["1d", DAY],
]);
/** How long after the DM its snooze buttons work. */
const SNOOZABLE_FOR = DAY;

/**
 * The DM: a card, or the text reminders set before the card were stored with. `snooze`:
 * the snooze buttons, for the reminder of `guildId` set at `setAt` (base 36), or the note
 * of when a snoozed one comes again (ms).
 */
function reminderDm(
	t: Catalog,
	r: Reminder,
	due: number,
	now: number,
	snooze?: { guildId: string; setAt: string } | { again: number },
) {
	const tr = t.fun.remindme;
	const late =
		now - due >= LATE_NOTE_AFTER_MS ? tr.late(seconds(due)) : undefined;
	if (r.text === undefined || r.link === undefined) {
		if (r.message === undefined)
			throw new Error(
				"a reminder with neither its text and link nor a message",
			);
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
	const link = button({
		// the text form links the message; the slash form, which has none, the channel
		label: /\/channels\/\d+\/\d+\/\d+$/.test(r.link)
			? tr.goToMessage
			: tr.goToChannel,
		url: r.link,
	});
	const snoozes =
		snooze && "setAt" in snooze
			? [...SNOOZES.keys()].map((by) =>
					button({
						label:
							by === "10m"
								? tr.snooze10m
								: by === "1h"
									? tr.snooze1h
									: tr.snooze1d,
						style: "secondary",
						customId: snoozeReminder.id(
							snooze.guildId,
							r.user_id,
							snooze.setAt,
							by,
						),
					}),
				)
			: [];
	return layout([
		container({}, [
			textBlock(tr.card(body, foot)),
			...(snooze && "again" in snooze
				? [textBlock(tr.snoozed(seconds(snooze.again)))]
				: []),
			row(link, ...snoozes),
		]),
	]);
}

export const reminder = timedEvent<Reminder>({
	kind: "send_pm",
	parse: (data) => REMINDER(data, "reminder", []),
	async run(ctx: BackgroundCtx, r, { due }) {
		// a reminder set before the card has no snooze: it has no time it was set
		const setAt =
			r.set_at === undefined || r.text === undefined
				? undefined
				: r.set_at.toString(36);
		await ctx.discord.dm(
			r.user_id,
			reminderDm(
				ctx.t,
				r,
				due,
				ctx.now(),
				setAt === undefined
					? undefined
					: { guildId: ctx.guild.id, setAt },
			),
		);
		if (setAt === undefined) return;
		await ctx.schedule(snoozable, r, {
			in: SNOOZABLE_FOR,
			key: snoozeKey(r.user_id, setAt),
		});
	},
});

/** A sent reminder, kept a day for its snooze buttons; nothing happens when it comes. */
export const snoozable = timedEvent<Reminder>({
	kind: "remind_snooze",
	parse: (data) => REMINDER(data, "snoozable reminder", []),
	run: async () => {},
});

/**
 * A canceled reminder, kept until it would have come, so Undo can bring it back; nothing
 * happens when it comes.
 */
export const canceledReminder = timedEvent<Reminder>({
	kind: "remind_canceled",
	parse: (data) => REMINDER(data, "canceled reminder", []),
	run: async () => {},
});

/** The key of a member's reminder set at `setAt` (base 36): what Cancel reminder cancels. */
const reminderKey = (userId: string, setAt: string) =>
	`REMINDME:${userId}:${setAt}`;
/** The start of the keys of a member's reminders. */
const remindersOf = (userId: string) => `REMINDME:${userId}:`;
/** The key of a canceled reminder's copy, for Undo. */
const undoKey = (userId: string, setAt: string) =>
	`REMINDUNDO:${userId}:${setAt}`;
/** The key of a sent reminder's snoozable copy. */
const snoozeKey = (userId: string, setAt: string) =>
	`REMINDSNOOZE:${userId}:${setAt}`;

/**
 * A snooze button on the DM: `<guild>|<user>|<when it was set, base 36>|<10m, 1h or 1d>`.
 * Pressed in the DM, outside the server: the server is the custom_id's.
 */
export const snoozeReminder = route({
	prefix: "REMINDSNOOZE",
	parse: ([guild, user, setAt, by]) => {
		const ms = by === undefined ? undefined : SNOOZES.get(by);
		return guild && user && setAt && ms !== undefined
			? { guild: guild as GuildId, user: user as UserId, setAt, ms }
			: undefined;
	},
	async handle(ctx, { guild, user, setAt, ms }): Promise<Response> {
		// the member it was sent to: only they have the DM
		if (ctx.user.id !== user)
			return fail(onlyFor(ctx.t, user, ctx.t.fun.remindme.snoozeWhat));
		const key = snoozeKey(user, setAt);
		const [kept] = await ctx.findScheduled(snoozable, key, {
			guildId: guild,
		});
		if (!kept) return fail(ctx.t.fun.remindme.cantSnooze);
		await ctx.cancelScheduled(key);
		await ctx.schedule(reminder, kept.payload, {
			in: ms,
			key: reminderKey(user, setAt),
			guildId: guild,
		});
		const now = ctx.now();
		return update(
			reminderDm(ctx.t, kept.payload, now, now, { again: now + ms }),
		);
	},
});

/** Cancel reminder: `<user>|<when it was set, base 36>`. Only that member may press it. */
export const cancelReminder = route({
	prefix: "REMINDCANCEL",
	requires: { guild: true },
	parse: ([user, setAt]) =>
		user && setAt ? { user: user as UserId, setAt } : undefined,
	async handle(ctx, { user, setAt }): Promise<Response> {
		if (ctx.user.id !== user)
			return fail(onlyFor(ctx.t, user, ctx.t.fun.remindme.cancelWhat));
		const tr = ctx.t.fun.remindme;
		const key = reminderKey(user, setAt);
		const waiting = (await ctx.findScheduled(reminder, key)).find(
			(r) => r.key === key,
		);
		if (!waiting) return update(layout([textBlock(tr.sentAlready)]));
		await ctx.cancelScheduled(key);
		// kept until it would have come, for Undo
		await ctx.schedule(canceledReminder, waiting.payload, {
			in: Math.max(0, waiting.due - ctx.now()),
			key: undoKey(user, setAt),
		});
		return update(
			layout([
				section(
					tr.canceled,
					button({
						label: tr.undo,
						emoji: "↩️",
						style: "secondary",
						customId: undoCancel.id(user, setAt),
					}),
				),
			]),
		);
	},
});

/**
 * Undo, after Cancel reminder: `<user>|<when it was set, base 36>`. The reminder comes when
 * it was going to, and the confirmation is shown again.
 */
export const undoCancel = route({
	prefix: "REMINDUNDO",
	requires: { guild: true },
	parse: ([user, setAt]) =>
		user && setAt ? { user: user as UserId, setAt } : undefined,
	async handle(ctx, { user, setAt }): Promise<Response> {
		const tr = ctx.t.fun.remindme;
		if (ctx.user.id !== user)
			return fail(onlyFor(ctx.t, user, tr.cancelWhat));
		const key = undoKey(user, setAt);
		const kept = (await ctx.findScheduled(canceledReminder, key)).find(
			(r) => r.key === key,
		);
		if (!kept) return fail(tr.cantUndo(slashMention("remindme")));
		await ctx.cancelScheduled(key);
		await ctx.schedule(reminder, kept.payload, {
			in: Math.max(0, kept.due - ctx.now()),
			key: reminderKey(user, setAt),
		});
		return update(confirmation(ctx, kept.due, setAt));
	},
});

/** When the reminder comes (ms), and Cancel reminder. */
function confirmation(ctx: GuildCtx, at: number, setAt: string) {
	return layout([
		textBlock(ctx.t.fun.remindme.set(seconds(at))),
		row(
			button({
				label: ctx.t.fun.remindme.cancel,
				style: "secondary",
				customId: cancelReminder.id(ctx.user.id, setAt),
			}),
		),
	]);
}

/**
 * Schedules the reminder and answers with when it comes and Cancel reminder.
 * `link`: the message it's about, or the channel.
 */
async function setReminder(
	ctx: GuildCtx,
	inMs: number,
	r: { text: string; link: string },
	visibility: "public" | "private",
): Promise<Response> {
	const now = ctx.now();
	const setAt = now.toString(36);
	await ctx.schedule(
		reminder,
		{
			user_id: ctx.user.id,
			text: r.text,
			link: r.link,
			channel_id: ctx.channelId,
			set_at: now,
		},
		{ in: inMs, key: reminderKey(ctx.user.id, setAt) },
	);
	return reply(confirmation(ctx, now + inMs, setAt), { visibility });
}

const channelLink = (ctx: GuildCtx) =>
	`https://discord.com/channels/${ctx.guild.id}/${ctx.channelId}`;

/**
 * `when`'s suggestions, each read back as how long from now: "2h → in 2 hours". Discord
 * doesn't tell the bot the member's time zone, so it can't say the clock time.
 */
function readBack(when: Arg<number>): Arg<number> {
	const suggest = when.autocomplete;
	if (!suggest) return when;
	return {
		...when,
		autocomplete: async (typed, ctx) =>
			(await suggest(typed, ctx)).map((c) => {
				const r = durationFromSlash(c.value);
				return "ms" in r
					? {
							name: ctx.t.fun.remindme.readBack(
								c.value,
								ctx.t.framework.format.duration(r.ms),
							),
							value: c.value,
						}
					: c;
			}),
	};
}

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
		when: readBack(
			arg.duration({
				description: (t) => t.fun.remindme.when,
			}),
		),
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
		return await setReminder(
			ctx,
			when,
			{ text: message, link },
			ctx.surface === "text" ? "public" : "private",
		);
	},
});

/** Characters of the note on Remind me about this; the message's first line if it has none. */
const NOTE_LENGTH = 1000;

/** Remind me about this's choices of when, by their value in the form. */
const PRESETS = [
	["10m", 10 * MINUTE],
	["1h", HOUR],
	["1d", DAY],
	["1w", 7 * DAY],
] as const;
const PRESET_MS: ReadonlyMap<string, number> = new Map(PRESETS);

/** Apps → Remind me about this: a form asking when (a choice, or typed), and a note. */
export const remindAbout = messageCommand({
	name: "Remind me about this",
	// timed events belong to a server, as /remindme's do
	requires: { guild: true },
	run(ctx, m) {
		const tr = ctx.t.fun.remindme;
		const modal: Modal = {
			title: tr.formTitle,
			customId: remindAboutRoute.id(m.channelId, m.id),
			items: [
				labelled({
					label: tr.whenLabelForm,
					key: "preset",
					input: radioGroup({
						required: false,
						options: PRESETS.map(([value]) => ({
							value,
							label: tr.presets[value],
						})),
					}),
				}),
				labelled({
					label: tr.typedLabel,
					description: tr.when,
					key: "when",
					input: textInput({
						required: false,
						maxLength: 100,
						placeholder: tr.whenPlaceholder,
					}),
				}),
				labelled({
					label: tr.noteLabel,
					description: tr.noteAbout,
					key: "note",
					input: textInput({
						style: "paragraph",
						required: false,
						maxLength: NOTE_LENGTH,
					}),
				}),
			],
		};
		return { kind: "modal", modal };
	},
});

/** The form's submit: `<channel>|<message>`, then what was typed. */
export const remindAboutRoute = route({
	prefix: "REMINDMSG",
	requires: { guild: true },
	// the ids the bot put in its own custom_id
	parse: ([channel, message]) =>
		channel && message
			? { channel: channel as ChannelId, message: message as MessageId }
			: undefined,
	async handle(ctx, { channel, message }): Promise<Response> {
		const tr = ctx.t.fun.remindme;
		// a typed time wins over the choice
		const typed = (ctx.input?.text("when") ?? "").trim();
		const preset = ctx.input?.choice("preset");
		const picked = preset ? PRESET_MS.get(preset) : undefined;
		if (!typed && picked === undefined) return warning(tr.noWhen);
		const when = typed ? durationFromSlash(typed) : { ms: picked! };
		if (!("ms" in when)) return warning(tr.cantReadWhen(code(typed)));
		const note = (ctx.input?.text("note") ?? "").trim();
		const m = note
			? undefined
			: await ctx.discord.fetchMessage(channel, message);
		return await setReminder(
			ctx,
			when.ms,
			{
				text: note || firstLine(m?.content ?? ""),
				link: `https://discord.com/channels/${ctx.guild.id}/${channel}/${message}`,
			},
			"private",
		);
	},
});

/** A reminder's text in the list: its first line, cut to this many characters. */
const LISTED_TEXT = 100;

/** What a reminder says, as the list shows it: its first line, quoted. */
function listedText(t: Catalog, r: Reminder) {
	const text = (r.text ?? r.message ?? "").trim();
	if (!text) return t.fun.remindme.noMessage;
	const line = text.split("\n")[0]!;
	const cut =
		line.length > LISTED_TEXT || text.includes("\n")
			? line.slice(0, LISTED_TEXT) + "…"
			: line;
	return userMarkdown(quoted(cut));
}

/**
 * The member's waiting reminders in this server, soonest first, a card each with Cancel, in
 * pages of 5 (`page` from 1; one past the end shows the last).
 */
async function remindersList(ctx: GuildCtx, page = 1) {
	const t = ctx.t.fun.reminders;
	const waiting = await ctx.findScheduled(reminder, remindersOf(ctx.user.id));
	if (!waiting.length)
		return layout([textBlock(t.none(slashMention("remindme")))]);
	const shown = pageOf(waiting, page, CARD_PAGE_SIZE);
	return layout([
		textBlock(t.heading(waiting.length)),
		...shown.items.map(({ key, due, payload }) =>
			itemCard<never>({
				text: t.entry(seconds(due), listedText(ctx.t, payload)),
				accessory: button({
					label: t.cancel,
					style: "secondary",
					customId: dropReminder.id(
						ctx.user.id,
						key.slice(remindersOf(ctx.user.id).length),
						String(shown.page),
					),
				}),
			}),
		),
		...pageButtons(ctx.t, shown.page, shown.pages, (n) =>
			remindersPage.id(ctx.user.id, String(n)),
		),
	]);
}

/** A page's number from a custom_id: 1 if it isn't one. */
const pageNumber = (s: string | undefined) =>
	s && /^\d+$/.test(s) ? Number(s) : 1;

/**
 * Cancel in the list: `<user>|<when it was set, base 36>|<page>`; that page of the list is
 * shown again.
 */
export const dropReminder = route({
	prefix: "REMINDDROP",
	requires: { guild: true },
	parse: ([user, setAt, page]) =>
		user && setAt
			? { user: user as UserId, setAt, page: pageNumber(page) }
			: undefined,
	async handle(ctx, { user, setAt, page }): Promise<Response> {
		if (ctx.user.id !== user)
			return fail(onlyFor(ctx.t, user, ctx.t.fun.reminders.cancelWhat));
		await ctx.cancelScheduled(reminderKey(user, setAt));
		return update(await remindersList(ctx, page));
	},
});

/** Previous and Next in the list: `<user>|<page>`. */
export const remindersPage = route({
	prefix: "REMINDPAGE",
	requires: { guild: true },
	parse: ([user, page]) =>
		user ? { user: user as UserId, page: pageNumber(page) } : undefined,
	async handle(ctx, { user, page }): Promise<Response> {
		if (ctx.user.id !== user)
			return fail(onlyFor(ctx.t, user, ctx.t.fun.reminders.pageWhat));
		return update(await remindersList(ctx, page));
	},
});

export const reminders = command({
	name: "reminders",
	docs: {
		path: "/help/fun/reminders",
		description: (t) => t.fun.reminders.description,
		extendedDescription: (t) => t.fun.reminders.extendedDescription,
		examples: (t) => t.fun.reminders.examples,
	},
	args: {},
	// reminders belong to a server, as /remindme's do
	requires: { guild: true },
	text: { requires: { ...funOn, textOnly: true, guild: true } },
	async run(ctx) {
		return reply(await remindersList(ctx), {
			visibility: ctx.surface === "text" ? "public" : "private",
		});
	},
});
