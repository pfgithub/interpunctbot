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
		usage: "remindme {Duration|when} {Optional|message}",
		description:
			"{Interpunct} will pm you with your reminder after the specified time runs out",
		examples: [
			{
				in: "remindme 10 years has ipv3 released yet?",
				out: "{Emoji|success} Reminder set for 10 years.",
			},
		],
	},
	args: {
		when: arg.duration({
			description: "When to remind. Example: 1hr 10min",
		}),
		message: arg.words({ description: "Message to send to you" }),
	},
	errorStyle: "fancy", // libfancy's `× Error:` on slash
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
