// purge: delete the last messages of a channel. Recent ones go in one bulk delete; Discord
// refuses those older than two weeks there, so they are deleted one at a time while a
// progress message counts them.

import { log } from "../../../log";
import {
	arg,
	command,
	fail,
	message,
	raw,
	reply,
	type Ctx,
	type Response,
} from "../../framework";

const DAY = 24 * 60 * 60 * 1000;
/** Discord's limit for bulk deletes is 14 days; 13 leaves a margin */
const BULK_MAX_AGE = 13 * DAY;
const PROGRESS_EVERY = 3000;
const DISCORD_EPOCH = 1420070400000;

/** When a message was sent, from its id (as discord.js's createdTimestamp). */
const sentAt = (id: string) => Number(BigInt(id) >> 22n) + DISCORD_EPOCH;

async function countError(
	ctx: Ctx,
	count: number,
): Promise<string | undefined> {
	if (!count) {
		const prefix = ctx.guild ? await ctx.guild.settings.getPrefix() : "";
		return `A message limit must be given, such as \`${prefix}purge 25\``;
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
	const recent = toDelete.filter((m) => sentAt(m.id) > oldest);
	const old = toDelete.filter((m) => sentAt(m.id) <= oldest);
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
			log.warn("purge: progress update failed", { err: e });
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
	await ctx.discord.deleteMessages(channel, [progress.id]);
	return reply(
		raw(
			`Succesfully deleted ${toDelete.length} messages.` +
				(skipped ? ` (Skipped ${skipped} pinned messages)` : ""),
		),
		{ tone: "success" },
	);
}

export const purge = command({
	name: "purge",
	docs: {
		path: "/help/channels/purge",
		usage: "purge {Required|message count}",
		description: "Purge messages in a channel. Skips pinned messages.",
		examples: [
			{
				in: "purge 1",
				out: "{Atmention|you}, {Emoji|success} Succesfully deleted 1 message.",
			},
		],
	},
	args: {
		count: arg.number({
			description: "Number of messages to purge",
			integer: true,
		}),
	},
	requires: { guild: true, runner: ["manage_messages_here"] },
	run,
});
