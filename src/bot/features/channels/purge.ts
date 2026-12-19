// purge: delete the last messages of a channel, or (Apps → interpunct → Delete from here
// down on a message) that message and every one after it, so nobody has to count. There is
// no undo, so it asks first (plans/ux-style.md rule 10), unless the member said not to ask
// again: the confirmation is public on text commands and private elsewhere, only who asked
// can answer it, and it becomes the progress and then the result. Recent messages go in
// one bulk delete; Discord refuses those older than two weeks there, so they are deleted
// one at a time while the message counts them. Filters (a member, bots, a text) narrow
// the last messages to those that match; the confirmation names them.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	snowflakeTime,
	type ChannelId,
	type MessageId,
	type UserId,
} from "../../../lib/snowflake";
import {
	emojiText,
	ACCENT,
	arg,
	askedBy,
	asksSkipped,
	callOf,
	channelMention,
	checkAnswer,
	command,
	confirmation,
	container,
	fail,
	finished,
	joinText,
	layout,
	mention,
	messageAction,
	progress,
	readAsked,
	reply,
	route,
	runnerHasIn,
	skipAsks,
	textBlock,
	Text,
	textOf,
	userText,
	type Ask,
	type Command,
	type Ctx,
	type FetchedMessage,
	type InServer,
	type Layout,
	type ListedMessage,
	type Plain,
	type Response,
} from "../../framework";
import { repeatEdits } from "../../framework/repeat-edits";
import { MAX_CUSTOM_ID } from "../../framework/limits";
import { DAY } from "../../../lib/time-units";
import { hasPermissions } from "../../../lib/permissions";

/** Discord's limit for bulk deletes is 14 days; 13 leaves a margin */
const BULK_MAX_AGE_MS = 13 * DAY;
/** how often the message is updated while old messages are deleted */
const PROGRESS_EVERY_MS = 3000;
/** what Discord gives in one page of a channel's messages, and what purge deletes at most */
const MAX_FETCH = 100;
/** the longest text to look for: it travels in the confirmation's custom_ids */
const MAX_CONTAINS = 25;

/** Which of the last messages to delete; every one given must match. */
type Filter = {
	user?: UserId;
	/** sent by a bot or a webhook */
	bots: boolean;
	/** has this text, in any case */
	contains?: string;
};

const matches = (f: Filter, m: ListedMessage): boolean =>
	(f.user === undefined || m.authorId === f.user) &&
	(!f.bots || m.bot) &&
	(f.contains === undefined ||
		m.content.toLowerCase().includes(f.contains.toLowerCase()));

/** The filter as custom_id parts (`|` and `%` escaped in the text), and back. */
const filterParts = (f: Filter): string[] => [
	f.user ?? "",
	f.bots ? "b" : "",
	(f.contains ?? "").replace(/%/g, "%25").replace(/\|/g, "%7C"),
];
function readFilter(
	user: string | undefined,
	bots: string | undefined,
	contains: string | undefined,
): Filter | undefined {
	if (user === undefined || bots === undefined || contains === undefined)
		return undefined;
	let text: string;
	try {
		text = decodeURIComponent(contains);
	} catch {
		return undefined;
	}
	return {
		// the user id the bot put in its own custom_id
		...(user ? { user: user as UserId } : {}),
		bots: bots === "b",
		...(text ? { contains: text } : {}),
	};
}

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

/** What's wrong with `count`, if anything (its text in the catalog). */
function countError(
	count: number,
): "tooLow" | "tooHigh" | "notWhole" | undefined {
	if (count < 1) return "tooLow";
	if (count > MAX_FETCH) return "tooHigh";
	if (!Number.isInteger(count)) return "notWhole";
	return undefined;
}

/** A card for the progress and the result. */
const card = (text: Text, accent?: number): Layout =>
	layout([container(accent ? { accent } : {}, [textBlock(text)])]);

/** `deleted` undefined: before any is deleted. */
function progressCard(ctx: Ctx, total: number, deleted?: number): Layout {
	return card(
		deleted === undefined
			? ctx.t.channels.purge.deleting(total)
			: ctx.t.channels.purge.deletingSlowly(total, deleted),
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
type Which = { count: number; from?: MessageId; filter?: Filter };

/** "Delete the last 25 messages in this channel?", "Delete this message and the 3 after it?" */
function question(ctx: Ctx, { count, from, filter }: Which): Plain {
	const t = ctx.t.channels.purge;
	if (filter) return t.matchingInLast(count);
	if (from === undefined) return t.lastInChannel(count);
	return count === 1 ? t.thisMessage : t.thisAndAfter(count - 1);
}

/** The filter's lines for the confirmation: "Only messages from @Alice." */
function filterLines(ctx: Ctx, f: Filter): Text[] {
	const t = ctx.t.channels.purge.only;
	return [
		...(f.user === undefined
			? []
			: [t.from(mention({ user: f.user, ping: false }))]),
		...(f.bots ? [t.bots] : []),
		...(f.contains === undefined
			? []
			: [t.containing(userText(f.contains))]),
	];
}

/** The confirmation, or with "Don't ask again" pressed before, the deleting at once. */
async function ask(
	ctx: Ctx,
	which: Which,
	detail: Plain | Text,
): Promise<Response> {
	const visibility = ctx.surface === "text" ? "public" : "private";
	if (await asksSkipped(ctx, ASK))
		return await deleteNow(ctx, which, undefined, visibility);
	const asked = askedBy(ctx);
	const id = (answer: string) =>
		answerRoute.id(
			answer,
			String(which.count),
			...asked,
			...(which.filter
				? ["", ...filterParts(which.filter)]
				: which.from === undefined
					? []
					: [which.from]),
		);
	// the longest answer's custom_id: the text to look for may not fit
	if (id("always").length > MAX_CUSTOM_ID)
		return fail(ctx.t.channels.purge.containsTooLong(MAX_CONTAINS));
	return reply(
		confirmation(ctx.t, {
			question: question(ctx, which),
			detail,
			action: which.filter
				? ctx.t.channels.purge.actionMatching
				: ctx.t.channels.purge.action(which.count),
			confirm: { customId: id("go") },
			dontAsk: { customId: id("always") },
			cancel: { customId: id("no") },
		}),
		{ visibility },
	);
}

async function run(
	ctx: Ctx,
	args: {
		count: number;
		user: { id: UserId } | undefined;
		bots: boolean;
		contains: string | undefined;
	},
): Promise<Response> {
	const { count } = args;
	const error = countError(count);
	if (error) return fail(ctx.t.channels.purge.count[error]);
	const contains = args.contains?.trim() || undefined;
	if (contains !== undefined && contains.length > MAX_CONTAINS)
		return fail(ctx.t.channels.purge.containsTooLong(MAX_CONTAINS));
	const filter: Filter | undefined =
		args.user || args.bots || contains !== undefined
			? {
					...(args.user ? { user: args.user.id } : {}),
					bots: args.bots,
					...(contains !== undefined ? { contains } : {}),
				}
			: undefined;
	const kept =
		ctx.surface === "text"
			? ctx.t.channels.purge.pinnedKeptText
			: ctx.t.channels.purge.pinnedKept;
	return await ask(
		ctx,
		{ count, ...(filter ? { filter } : {}) },
		filter
			? joinText([...filterLines(ctx, filter), textOf(kept)], "\n")
			: kept,
	);
}

type Answer = {
	answer: "go" | "always" | "no";
	count: number;
	user: string;
	at: number;
	from?: MessageId;
	filter?: Filter;
};

/** The confirmation's buttons: Delete, Don't ask again, Cancel. */
export const answerRoute = route<Answer, InServer>({
	prefix: "PURGE",
	// checked again on the press: they or the bot may have lost the permission since
	requires: deleting,
	parse: ([answer, count, user, at, from, ...filter]) => {
		const asked = readAsked(user, at);
		const n = Number(count);
		const f = filter.length
			? readFilter(filter[0], filter[1], filter[2])
			: undefined;
		if (
			(answer !== "go" && answer !== "always" && answer !== "no") ||
			!asked ||
			countError(n) !== undefined ||
			(filter.length && !f)
		)
			return undefined;
		return {
			answer,
			count: n,
			...asked,
			// the message id the bot put in its own custom_id
			...(from ? { from: from as MessageId } : {}),
			...(f ? { filter: f } : {}),
		};
	},
	async handle(ctx, a) {
		const early = checkAnswer(ctx, a, {
			use: ctx.t.channels.purge.use(await callOf(ctx, purge)),
			does: ctx.t.channels.purge.does,
			nothing: ctx.t.channels.purge.nothing,
		});
		if (early) return early;
		if (a.answer === "no") return finished(ctx.t.channels.purge.canceled);
		if (a.answer === "always") await skipAsks(ctx, ASK);
		return await deleteNow(
			ctx,
			{
				count: a.count,
				...(a.from ? { from: a.from } : {}),
				...(a.filter ? { filter: a.filter } : {}),
			},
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
): Promise<ListedMessage[]> {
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
): Promise<ListedMessage[] | undefined> {
	const page = await ctx.discord.messages(channelId, MAX_FETCH);
	const at = page.findIndex((m) => m.id === from);
	return at < 0 ? undefined : page.slice(0, at + 1);
}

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
	if (!latest) {
		const tooFar = ctx.t.channels.purge.tooFar;
		return ctx.message ? finished(tooFar) : fail(tooFar);
	}
	const { filter } = which;
	const matching = filter ? latest.filter((m) => matches(filter, m)) : latest;
	const toDelete = matching.filter((m) => !m.pinned && m.id !== except);
	const skipped = matching.filter((m) => m.pinned).length;
	const total = toDelete.length;
	if (filter && !total) {
		const none = ctx.t.channels.purge.noneMatched(which.count);
		return ctx.message ? finished(none) : reply(none, { visibility });
	}
	return progress(
		progressCard(ctx, total),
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
					() => show(progressCard(ctx, total, deleted)),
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
				ctx.t.channels.purge.deleted(
					emojiText("success"),
					total,
					skipped,
				),
				ACCENT.on,
			);
		},
		visibility,
	);
}

export const purge: Command = command({
	name: "purge",
	docs: {
		args: {
			count: (t) => t.channels.purge.labels.count,
			user: (t) => t.channels.purge.labels.user,
			bots: (t) => t.channels.purge.labels.bots,
			contains: (t) => t.channels.purge.labels.contains,
		},
		path: "/help/channels/purge",
		description: (t) => t.channels.purge.description,
		extendedDescription: (t) => t.channels.purge.extendedDescription,
		examples: (t) => t.channels.purge.examples,
	},
	args: {
		count: arg.number({
			description: (t) => t.channels.purge.args.count,
			integer: true,
			min: 1,
			max: MAX_FETCH,
		}),
		user: arg.optionalFirst(
			arg.user({ description: (t) => t.channels.purge.args.user }),
		),
		bots: arg.flag({
			description: (t) => t.channels.purge.args.bots,
			keyword: "bots",
		}),
		contains: arg.optional(
			arg.afterKeyword(
				"contains",
				arg.words({
					description: (t) => t.channels.purge.args.contains,
					maxLength: MAX_CONTAINS,
				}),
			),
		),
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
	label: (t) => t.channels.purge.fromHere,
	offer: (ctx, m) =>
		ctx.guild !== undefined &&
		runnerHasIn(ctx, m.channelId, P.ManageMessages) &&
		botCanDelete(ctx, m.channelId),
	async run(ctx: Ctx, m: FetchedMessage) {
		if (!runnerHasIn(ctx, m.channelId, P.ManageMessages))
			return fail(
				ctx.t.channels.purge.needPermission(
					channelMention(m.channelId),
				),
			);
		const list = await fromMessage(ctx, m.channelId, m.id);
		if (!list) return fail(ctx.t.channels.purge.tooFar);
		const pinned = list.filter((x) => x.pinned).length;
		return await ask(
			ctx,
			{ count: list.length, from: m.id },
			pinned
				? ctx.t.channels.purge.pinnedKeptBeforeAnswer
				: ctx.t.channels.purge.beforeAnswer,
		);
	},
});
