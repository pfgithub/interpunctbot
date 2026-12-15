// purge: delete the last messages of a channel. Recent ones go in one bulk delete; Discord
// refuses those older than two weeks there, so they are deleted one at a time while a
// progress message counts them.

import { logger } from "../../../observability/log";
import { snowflakeTime } from "../../../lib/snowflake";
import {
	callOf,
	arg,
	command,
	fail,
	message,
	raw,
	reply,
	type Command,
	type Ctx,
	type Response,
} from "../../framework";

const log = logger("purge");

const DAY = 24 * 60 * 60 * 1000;
/** Discord's limit for bulk deletes is 14 days; 13 leaves a margin */
const BULK_MAX_AGE = 13 * DAY;
const PROGRESS_EVERY = 3000;

async function countError(
	ctx: Ctx,
	count: number,
): Promise<string | undefined> {
	if (!count) {
		const example = await callOf(ctx, purge, { count: "25" });
		return `A message limit must be given, such as ${example.markdown}`;
	}
	if (count < 1) return "Message limit must be positive.";
	if (count > 100) return "Message limit must be between 1 and 100";
	if (!Number.isInteger(count)) return "Message limit must be an integer.";
	return undefined;
}

function progressText(deleted: number, total: number): string {
	const marks = Math.floor((deleted / total) * 10);
	return `Deleting messages... [\`${"X".repeat(marks) + " ".repeat(10 - marks)}\`] (${deleted} / ${total})`;
}

async function run(ctx: Ctx, { count }: { count: number }): Promise<Response> {
	const error = await countError(ctx, count);
	if (error) return fail(raw(error));

	const channel = ctx.channelId;
	const latest = await ctx.discord.messages(channel, count);
	const toDelete = latest.filter((m) => !m.pinned);
	const skipped = latest.length - toDelete.length;
	const progress = await ctx.discord.send(
		channel,
		message(`Deleting ${toDelete.length} messages...`),
	);
	const oldest = ctx.now() - BULK_MAX_AGE;
	const recent = toDelete.filter((m) => snowflakeTime(m.id) > oldest);
	const old = toDelete.filter((m) => snowflakeTime(m.id) <= oldest);
	await ctx.discord.deleteMessages(
		channel,
		recent.map((m) => m.id),
	);
	let deleted = recent.length;

	let done = false;
	let timer: NodeJS.Timeout | undefined;
	const showProgress = async () => {
		try {
			await ctx.discord.edit(
				channel,
				progress.id,
				message(raw(progressText(deleted, toDelete.length))),
			);
		} catch (e) {
			// the message is gone or can't be edited: stop updating it
			log.warn("updating the progress failed", { err: e });
			return;
		}
		if (!done)
			timer = setTimeout(() => void showProgress(), PROGRESS_EVERY);
	};
	timer = setTimeout(() => void showProgress(), PROGRESS_EVERY);
	try {
		for (const m of old) {
			await ctx.discord.deleteMessages(channel, [m.id]);
			deleted++;
		}
	} finally {
		done = true;
		clearTimeout(timer);
	}
	// the messages are gone either way: a progress message that can't be deleted is left
	await ctx.discord
		.deleteMessages(channel, [progress.id])
		.catch((e: unknown) =>
			log.warn("deleting the progress message failed", { err: e }),
		);
	return reply(
		raw(
			`Deleted ${plural(toDelete.length, "message")} in this channel.` +
				(skipped ? ` Kept ${plural(skipped, "pinned message")}.` : ""),
		),
		{ tone: "success" },
	);
}

/** "1 message", "2 messages" */
const plural = (n: number, thing: string) =>
	`${n} ${thing}${n === 1 ? "" : "s"}`;

export const purge: Command = command({
	name: "purge",
	docs: {
		args: { count: "message count" },
		path: "/help/channels/purge",
		description:
			"Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.",
		extendedDescription:
			'In the text form, your command message is one of them. Messages older than about two weeks are deleted one at a time, which is slower; {Interpunct} shows a progress message meanwhile. {Interpunct} needs Manage Messages in the channel.\n\n{Heading|Common problems}\n- "I need the Manage Messages permission in this channel to use purge." → Give {Interpunct} Manage Messages in the channel.',
		examples: [
			{
				in: "purge 4",
				out: "{Atmention|you}, {Emoji|success} Deleted 3 messages in this channel. Kept 1 pinned message.",
			},
			{
				in: "purge 101",
				out: "{Atmention|you}, {Emoji|failure} Message limit must be between 1 and 100",
			},
		],
	},
	args: {
		count: arg.number({
			description: "How many messages to delete, from 1 to 100",
			integer: true,
		}),
	},
	requires: {
		guild: true,
		runner: ["manage_messages_here"],
		bot: ["manage_messages"],
	},
	run,
});
