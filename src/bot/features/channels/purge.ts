// purge: delete the last messages of a channel, or (Apps → interpunct → Delete from here
// down on a message) that message and every one after it, so nobody has to count. There is
// no undo, so it asks first (plans/ux-style.md rule 10), unless the member said not to ask
// again: the confirmation is public on text commands and private elsewhere, only who asked
// can answer it, and it becomes the progress and then the result. Recent messages go in
// one bulk delete; Discord refuses those older than two weeks there, so they are deleted
// one at a time while the message counts them.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	snowflakeTime,
	type ChannelId,
	type MessageId,
} from "../../../lib/snowflake";
import {
	ACCENT,
	arg,
	askedBy,
	asksSkipped,
	callOf,
	checkAnswer,
	command,
	confirmation,
	container,
	emoji,
	fail,
	finished,
	layout,
	markup,
	messageAction,
	progress,
	raw,
	readAsked,
	reply,
	route,
	runnerHasIn,
	skipAsks,
	textBlock,
	type Ask,
	type Command,
	type Ctx,
	type FetchedMessage,
	type InServer,
	type Layout,
	type Response,
} from "../../framework";
import { plural } from "../../../lib/text";
import { repeatEdits } from "../../framework/repeat-edits";
import { DAY } from "../../../lib/time-units";
import { hasPermissions } from "../../../lib/permissions";

/** Discord's limit for bulk deletes is 14 days; 13 leaves a margin */
const BULK_MAX_AGE_MS = 13 * DAY;
/** how often the message is updated while old messages are deleted */
const PROGRESS_EVERY_MS = 3000;
/** what Discord gives in one page of a channel's messages, and what purge deletes at most */
const MAX_FETCH = 100;

type Listed = { id: MessageId; pinned: boolean };

/**
 * `messages` split by what Discord allows: the `recent` ones can go in one bulk delete,
 * the `old` ones (past BULK_MAX_AGE_MS at `now`) only one at a time.
 */
function byAge<M extends { id: MessageId }>(
	messages: readonly M[],
	now: number,
): { recent: M[]; old: M[] } {
	const oldest = now - BULK_MAX_AGE_MS;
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

/** A card for the progress and the result. */
const card = (text: string, accent?: number): Layout =>
	layout([container(accent ? { accent } : {}, [textBlock(raw(text))])]);

/** `deleted` undefined: before any is deleted. */
function progressCard(total: number, deleted?: number): Layout {
	return card(
		`**Deleting ${messageCount(total)}…**` +
			(deleted === undefined
				? ""
				: `\n${deleted} of ${total} deleted.\n-# Messages older than two weeks go one at a time, so this takes a while.`),
	);
}

/** The kind of ask, for "Don't ask again" (asking.ts asksSkipped). */
const ASK = "purge" satisfies Ask;

const deleting: InServer = {
	guild: true,
	runner: ["manage_messages_here"],
	bot: ["manage_messages"],
};

/**
 * What to delete: the last `count` messages, or (`from`) a message and every one after
 * it, at most 100.
 */
type Which = { count: number; from?: MessageId };

/** "Delete the last 25 messages in this channel?", "Delete this message and the 3 after it?" */
function question({ count, from }: Which): string {
	if (from === undefined)
		return `Delete the last ${messageCount(count)} in this channel?`;
	return count === 1
		? "Delete this message?"
		: `Delete this message and the ${messageCount(count - 1)} after it?`;
}

/** The confirmation, or with "Don't ask again" pressed before, the deleting at once. */
async function ask(ctx: Ctx, which: Which, detail: string): Promise<Response> {
	const visibility = ctx.surface === "text" ? "public" : "private";
	if (await asksSkipped(ctx, ASK))
		return await deleteNow(ctx, which, undefined, visibility);
	const messages = messageCount(which.count);
	const asked = askedBy(ctx);
	const id = (answer: string) =>
		answerRoute.id(
			answer,
			String(which.count),
			...asked,
			...(which.from === undefined ? [] : [which.from]),
		);
	return reply(
		confirmation(ctx.t, {
			question: question(which),
			detail,
			action: `Delete ${messages}`,
			confirm: { customId: id("go") },
			dontAsk: { customId: id("always") },
			cancel: { customId: id("no") },
		}),
		{ visibility },
	);
}

async function run(ctx: Ctx, { count }: { count: number }): Promise<Response> {
	const error = countError(count);
	if (error) return fail(raw(error));
	return await ask(
		ctx,
		{ count },
		ctx.surface === "text"
			? "Pinned messages are kept. Your command message is one of them."
			: "Pinned messages are kept.",
	);
}

type Answer = {
	answer: "go" | "always" | "no";
	count: number;
	user: string;
	at: number;
	from?: MessageId;
};

/** The confirmation's buttons: Delete, Don't ask again, Cancel. */
export const answerRoute = route<Answer, InServer>({
	prefix: "PURGE",
	// checked again on the press: they or the bot may have lost the permission since
	requires: deleting,
	parse: ([answer, count, user, at, from]) => {
		const asked = readAsked(user, at);
		const n = Number(count);
		if (
			(answer !== "go" && answer !== "always" && answer !== "no") ||
			!asked ||
			countError(n) !== undefined
		)
			return undefined;
		return {
			answer,
			count: n,
			...asked,
			// the message id the bot put in its own custom_id
			...(from ? { from: from as MessageId } : {}),
		};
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
		return await deleteNow(
			ctx,
			{ count: a.count, ...(a.from ? { from: a.from } : {}) },
			ctx.message?.id,
		);
	},
});

/**
 * The channel's last `count` messages (at most 100) but `except`: one more is fetched to
 * make up for it, from a second page when the first is full.
 */
async function lastMessages(
	ctx: Ctx,
	count: number,
	except: MessageId | undefined,
): Promise<Listed[]> {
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

/** `from` and every message after it (newest first), at most 100; undefined if it's further up. */
async function fromMessage(
	ctx: Ctx,
	channelId: ChannelId,
	from: MessageId,
): Promise<Listed[] | undefined> {
	const page = await ctx.discord.messages(channelId, MAX_FETCH);
	const at = page.findIndex((m) => m.id === from);
	return at < 0 ? undefined : page.slice(0, at + 1);
}

const TOO_FAR =
	"That message is more than 100 messages up (or gone): I can delete at most the last 100 at once.";

/**
 * Deletes what `which` says but pinned messages and `except` (the confirmation), as a
 * message that counts them while it works and then says what it did: the confirmation
 * pressed, or a new one.
 */
async function deleteNow(
	ctx: Ctx,
	which: Which,
	except?: MessageId,
	visibility: "public" | "private" = "private",
): Promise<Response> {
	const channel = ctx.channelId;
	const latest =
		which.from === undefined
			? await lastMessages(ctx, which.count, except)
			: await fromMessage(ctx, channel, which.from);
	if (!latest) return ctx.message ? finished(TOO_FAR) : fail(TOO_FAR);
	const toDelete = latest.filter((m) => !m.pinned && m.id !== except);
	const skipped = latest.length - toDelete.length;
	const total = toDelete.length;
	return progress(
		progressCard(total),
		async (show) => {
			const { recent, old } = byAge(toDelete, ctx.now());
			await ctx.discord.deleteMessages(
				channel,
				recent.map((m) => m.id),
			);
			let deleted = recent.length;
			if (old.length) {
				// an edit that fails (the message is gone) stops the edits
				const edits = repeatEdits(
					() => show(progressCard(total, deleted)),
					PROGRESS_EVERY_MS,
				);
				try {
					for (const m of old) {
						await ctx.discord.deleteMessages(channel, [m.id]);
						deleted++;
					}
				} finally {
					edits.end();
				}
			}
			return card(
				`${emoji("success")} Deleted ${messageCount(total)} in this channel.` +
					(skipped
						? ` Kept ${skipped} ${plural(skipped, "pinned message")}.`
						: ""),
				ACCENT.on,
			);
		},
		visibility,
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
			'In the text form, your command message is one of them. {Interpunct} asks first, since deleted messages can\'t come back: only you can answer, and {Bold|Don\'t ask again} deletes them and stops the question for you in this server. Messages older than about two weeks are deleted one at a time, which is slower; the question counts them meanwhile, then says what was deleted. {Interpunct} needs Manage Messages in the channel.\n\nTo delete a message and every one after it without counting them, right-click (or tap and hold) the first one and choose Apps → interpunct → Delete from here down.\n\n{Heading|Common problems}\n- "I need the Manage Messages permission in this channel to use purge." → Give {Interpunct} Manage Messages in the channel.\n- "That message is more than 100 messages up" → Delete from a message further down, then again.',
		examples: ["purge 4", "purge 101"],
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

/** Whether the bot has Manage Messages in `channelId`; not knowing counts as yes. */
const botCanDelete = (ctx: Ctx, channelId: ChannelId): boolean =>
	hasPermissions(
		ctx.guilds.botPermissionsFor(channelId),
		P.ManageMessages,
	) !== false;

/**
 * Apps → interpunct → Delete from here down: the message and every one after it, asked
 * as purge asks. For members with Manage Messages there; the purge route checks again.
 */
export const purgeFromHere = messageAction({
	id: "purge",
	label: "Delete from here down",
	offer: (ctx, m) =>
		ctx.guild !== undefined &&
		runnerHasIn(ctx, m.channelId, P.ManageMessages) &&
		botCanDelete(ctx, m.channelId),
	async run(ctx: Ctx, m: FetchedMessage) {
		if (!runnerHasIn(ctx, m.channelId, P.ManageMessages))
			return fail(
				raw(
					`You need permission to Manage Messages in <#${m.channelId}> to delete messages there.`,
				),
			);
		const list = await fromMessage(ctx, m.channelId, m.id);
		if (!list) return fail(TOO_FAR);
		const pinned = list.filter((x) => x.pinned).length;
		return await ask(
			ctx,
			{ count: list.length, from: m.id },
			pinned
				? "Pinned messages are kept. Messages sent before you answer go too."
				: "Messages sent before you answer go too.",
		);
	},
});
