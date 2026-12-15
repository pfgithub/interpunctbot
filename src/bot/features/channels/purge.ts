// purge: delete the last messages of a channel. There is no undo, so it asks first
// (plans/ux-style.md rule 10), unless the member said not to ask again: the confirmation is
// public on text commands and private on slash, only who asked can answer it, and it
// becomes the result. Recent messages go in one bulk delete; Discord refuses those older
// than two weeks there, so they are deleted one at a time while a progress message counts
// them.

import { logger } from "../../../observability/log";
import { snowflakeTime, type MessageId } from "../../../lib/snowflake";
import {
	arg,
	askedBy,
	asksSkipped,
	callOf,
	checkAnswer,
	command,
	confirmation,
	emoji,
	fail,
	finished,
	markup,
	message,
	raw,
	readAsked,
	reply,
	route,
	skipAsks,
	type Ask,
	type Command,
	type Ctx,
	type InServer,
	type Response,
} from "../../framework";
import { plural } from "../../../lib/text";

const log = logger("purge");

const DAY = 24 * 60 * 60 * 1000;
/** Discord's limit for bulk deletes is 14 days; 13 leaves a margin */
const BULK_MAX_AGE = 13 * DAY;
const PROGRESS_EVERY = 3000;
/** what Discord gives in one page of a channel's messages, and what purge deletes at most */
const MAX_FETCH = 100;

/**
 * `messages` split by what Discord allows: the `recent` ones can go in one bulk delete,
 * the `old` ones (past BULK_MAX_AGE at `now`) only one at a time.
 */
function byAge<M extends { id: MessageId }>(
	messages: readonly M[],
	now: number,
): { recent: M[]; old: M[] } {
	const oldest = now - BULK_MAX_AGE;
	return {
		recent: messages.filter((m) => snowflakeTime(m.id) > oldest),
		old: messages.filter((m) => snowflakeTime(m.id) <= oldest),
	};
}

/** What's wrong with `count`, if anything. */
function countError(count: number): string | undefined {
	if (count < 1) return "The count must be at least 1.";
	if (count > MAX_FETCH) return "The count must be between 1 and 100.";
	if (!Number.isInteger(count)) return "The count must be a whole number.";
	return undefined;
}

/** "1 message", "3 messages" */
const messageCount = (n: number) => `${n} ${plural(n, "message")}`;

function progressText(deleted: number, total: number): string {
	const marks = Math.floor((deleted / total) * 10);
	return `Deleting messages... [\`${"X".repeat(marks) + " ".repeat(10 - marks)}\`] (${deleted} / ${total})`;
}

/** The kind of ask, for "Don't ask again" (asking.ts asksSkipped). */
const ASK = "purge" satisfies Ask;

const deleting: InServer = {
	guild: true,
	runner: ["manage_messages_here"],
	bot: ["manage_messages"],
};

async function run(ctx: Ctx, { count }: { count: number }): Promise<Response> {
	const error = countError(count);
	if (error) return fail(raw(error));
	if (await asksSkipped(ctx, ASK))
		return reply(raw(await deleteLast(ctx, count)), { tone: "success" });
	const messages = messageCount(count);
	const asked = askedBy(ctx);
	const id = (answer: string) =>
		answerRoute.id(answer, String(count), ...asked);
	return reply(
		confirmation({
			question: `Delete the last ${messages} in this channel?`,
			detail:
				ctx.surface === "text"
					? "Pinned messages are kept. Your command message is one of them."
					: "Pinned messages are kept.",
			action: `Delete ${messages}`,
			confirm: { customId: id("go") },
			dontAsk: { customId: id("always") },
			cancel: { customId: id("no") },
		}),
		{ visibility: ctx.surface === "text" ? "public" : "private" },
	);
}

type Answer = {
	answer: "go" | "always" | "no";
	count: number;
	user: string;
	at: number;
};

/** The confirmation's buttons: Delete, Don't ask again, Cancel. */
export const answerRoute = route<Answer, InServer>({
	prefix: "PURGE",
	// checked again on the press: they or the bot may have lost the permission since
	requires: deleting,
	parse: ([answer, count, user, at]) => {
		const asked = readAsked(user, at);
		const n = Number(count);
		if (
			(answer !== "go" && answer !== "always" && answer !== "no") ||
			!asked ||
			!Number.isInteger(n) ||
			n < 1 ||
			n > MAX_FETCH
		)
			return undefined;
		return { answer, count: n, ...asked };
	},
	async handle(ctx, a) {
		const early = checkAnswer(ctx, a, {
			use: markup`use ${await callOf(ctx, purge)}`,
			does: "delete messages",
			nothing: "nothing was deleted",
		});
		if (early) return early;
		if (a.answer === "no")
			return finished("Canceled. Nothing was deleted.");
		if (a.answer === "always") await skipAsks(ctx, ASK);
		const done = await deleteLast(ctx, a.count, ctx.message?.id);
		return finished(markup`${raw(emoji("success"))} ${done}`);
	},
});

/**
 * The channel's last `count` messages (at most 100) but `except`: one more is fetched to
 * make up for it, from a second page when the first is full.
 */
async function lastMessages(
	ctx: Ctx,
	count: number,
	except: string | undefined,
): Promise<{ id: MessageId; pinned: boolean }[]> {
	const page = await ctx.discord.messages(
		ctx.channelId,
		except === undefined ? count : Math.min(count + 1, MAX_FETCH),
	);
	const list = page.filter((m) => m.id !== except);
	const oldest = page.at(-1);
	if (list.length < count && page.length === MAX_FETCH && oldest)
		list.push(
			...(await ctx.discord.messages(
				ctx.channelId,
				count - list.length,
				oldest.id,
			)),
		);
	return list.slice(0, count);
}

/**
 * Deletes the channel's last `count` messages but pinned ones and `except` (the
 * confirmation), with a progress message meanwhile; what it did.
 */
async function deleteLast(
	ctx: Ctx,
	count: number,
	except?: string,
): Promise<string> {
	const channel = ctx.channelId;
	const latest = await lastMessages(ctx, count, except);
	const toDelete = latest.filter((m) => !m.pinned);
	const skipped = latest.length - toDelete.length;
	const progress = await ctx.discord.send(
		channel,
		message(`Deleting ${messageCount(toDelete.length)}...`),
	);
	const { recent, old } = byAge(toDelete, ctx.now());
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
	return (
		`Deleted ${messageCount(toDelete.length)} in this channel.` +
		(skipped
			? ` Kept ${skipped} ${plural(skipped, "pinned message")}.`
			: "")
	);
}

export const purge: Command = command({
	name: "purge",
	docs: {
		args: { count: "message count" },
		path: "/help/channels/purge",
		description:
			"Delete the last messages in this channel, skipping pinned ones. Pinned messages count toward the number but are kept.",
		extendedDescription:
			"In the text form, your command message is one of them. {Interpunct} asks first, since deleted messages can't come back: only you can answer, and {Bold|Don't ask again} deletes them and stops the question for you in this server. Messages older than about two weeks are deleted one at a time, which is slower; {Interpunct} shows a progress message meanwhile. {Interpunct} needs Manage Messages in the channel.\n\n{Heading|Common problems}\n- \"I need the Manage Messages permission in this channel to use purge.\" → Give {Interpunct} Manage Messages in the channel.",
		examples: [
			{
				in: "purge 4",
				out: "{Bold|Delete the last 4 messages in this channel?} Pinned messages are kept. Your command message is one of them. You can't undo this. Then {Bold|Delete 4 messages}: {Emoji|success} Deleted 3 messages in this channel. Kept 1 pinned message.",
			},
			{
				in: "purge 101",
				out: "{Atmention|you}, {Emoji|failure} The count must be between 1 and 100.",
			},
		],
	},
	args: {
		count: arg.number({
			description: "How many messages to delete, from 1 to 100",
			integer: true,
		}),
	},
	requires: deleting,
	run,
});
