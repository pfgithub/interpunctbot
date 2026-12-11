// remindme and /remindme: a DM with your message after the time you choose. The two
// forms answer differently: the text form links to the command's message, needs fun on
// and allows an empty message; the slash form names the channel and time, answers only
// you and ignores fun.
//
// A reminder is a timed event (kind send_pm, as reminders were always counted): one a
// minute or more ahead is a row in timed_events_at2 and survives restarts.

import {
	arg,
	command,
	fail,
	raw,
	reply,
	timedEvent,
	type BackgroundCtx,
} from "../../framework";

/** A reminder sent this late (the bot was offline when it was due) says so. */
const LATE_NOTE_AFTER_MS = 5 * 60 * 1000;

type Reminder = {
	user_id: string;
	/** the whole DM */
	message: string;
};

export const reminder = timedEvent<Reminder>({
	kind: "send_pm",
	parse(data) {
		const r = data as Partial<Reminder> | null;
		return r &&
			typeof r.user_id === "string" &&
			typeof r.message === "string"
			? { user_id: r.user_id, message: r.message }
			: undefined;
	},
	async run(ctx: BackgroundCtx, r, { due }) {
		let message = r.message;
		if (ctx.now() - due >= LATE_NOTE_AFTER_MS) {
			const noted =
				message +
				`\n-# Sent late: this reminder was due <t:${Math.floor(due / 1000)}:R>, while the bot was offline.`;
			if (noted.length <= 2000) message = noted;
		}
		await ctx.discord.dm(r.user_id, { text: raw(message) });
	},
});

/** Each line of the message as a quote. */
const quoted = (text: string) =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

const remindme = command({
	name: "remindme",
	docs: {
		path: "/help/fun/remindme",
		usage: "remindme {Required|time} {Optional|message}",
		description:
			"Get a DM from inter·punct with your message after the time you choose.",
		extendedDescription: `It works only in a server. You can't list or cancel your reminders. The slash form works even when fun is turned off; the text form doesn't.
- Text form: the reminder links back to your message, and the message is optional.
- Slash form: the reminder names the channel and the time you set it, and the confirmation is shown only to you.

Reminders a minute or more ahead survive restarts. A reminder that comes due while {Interpunct} is offline is sent late, with a note saying so.

{Heading|Common problems}
- "Usage: …remindme <time> [message]" (text form) or "error in argument [missing number]" (slash) → Give the time as a number and a unit, like 1h 10m.
- No DM arrived → Allow DMs from server members in a server you share with {Interpunct}.`,
		examples: [
			{
				in: "remindme 1d stretch",
				out: "{Emoji|success} Reminder set for December 12, 2026 9:00 AM (in a day)",
			},
			{
				custom: "A day later, in your DMs:\n{ExampleBotMessage|Reminder: (a link to your message)\n> stretch}",
			},
		],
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
	errorStyle: "fancy", // `× Error:` on slash, as its users know it
	text: { requires: { fun: true, textOnly: true } },
	async run(ctx, { when, message }) {
		// timed events belong to a guild (error reports, data deletion); slash commands
		// don't reach here from DMs
		if (!ctx.guild) return fail("remindme is not supported in PMs");
		const now = ctx.now();
		const text = ctx.textMessage
			? `Reminder: https://discord.com/channels/${ctx.guild.id}/${ctx.channelId}/${ctx.textMessage.id}\n${quoted(message)}`
			: `Reminder in <#${ctx.channelId}> from <t:${Math.floor(now / 1000)}>:\n${quoted(message)}`;
		await ctx.schedule(
			reminder,
			{ user_id: ctx.user.id, message: text },
			{ in: when, search: "REMINDME:" + ctx.user.id },
		);
		const at = Math.floor((now + when) / 1000);
		const set = `Reminder set for <t:${at}> (<t:${at}:R>)`;
		return ctx.surface === "text"
			? reply(raw(set), { tone: "success" })
			: reply(raw(set), { visibility: "private" });
	},
});

export const remindmeCommands = [remindme];
