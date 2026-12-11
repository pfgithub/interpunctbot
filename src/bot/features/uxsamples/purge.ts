// Sample: `purge` with a confirmation (plans/ux-style.md, "Destructive actions"). The
// command checks everything it can, then asks; Delete does the work and the confirmation
// becomes the result; Cancel and an expired confirmation say nothing was deleted. Only the
// member who asked can answer. The confirmation is private on slash and public on text.

import { snowflakeTime } from "../../../lib/snowflake";
import {
	button,
	container,
	denial,
	fail,
	layout,
	md,
	mention,
	raw,
	reply,
	route,
	row,
	textBlock,
	update,
	type Command,
	type Ctx,
	type Requires,
	type Response,
	type Text,
} from "../../framework";
import { commandRef, denied } from "./style";

/** How long a confirmation can be answered. */
export const CONFIRM_FOR_MS = 5 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
/** Discord refuses bulk deletes of messages older than 14 days; 13 leaves a margin */
const BULK_MAX_AGE = 13 * DAY;
/** Discord's red, repeated by the words: colour never carries the meaning alone */
const DESTRUCTIVE = 0xda373c;

const runner: Requires = { guild: true, runner: ["manage_messages_here"] };

const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

/** The bot's Manage Messages here, in the guide's words; undefined if it has it. */
async function botDenied(ctx: Ctx): Promise<Text | undefined> {
	if (!(await denial(ctx, { bot: ["manage_messages"] }))) return undefined;
	return raw(
		"I need the **Manage Messages** permission in this channel to delete messages. Give it to my role in the channel's permissions, then try again.",
	);
}

/** A finished confirmation: its text, no buttons. */
const result = (text: Text) =>
	update(layout([container({}, [textBlock(text)])]));

async function run(
	ctx: Ctx,
	args: { [name: string]: unknown },
): Promise<Response> {
	const no =
		(await denied(ctx, runner, "delete messages")) ??
		(await botDenied(ctx));
	if (no) return fail(no);
	const count = Number(args.count);
	if (!Number.isInteger(count) || count < 1 || count > 100) {
		const usage = await commandRef(ctx, "purge", "purge 25");
		return fail(
			ctx.surface === "text"
				? md`Give the number of messages to delete, from 1 to 100. For example: ${usage}`
				: md`Give the number of messages to delete, from 1 to 100. For example: ${usage} with ${raw("`count: 25`")}`,
		);
	}
	const user = ctx.user.id;
	const at = ctx.now().toString(36);
	const deleteLabel = `Delete ${plural(count, "message", "messages")}`;
	return reply(
		layout([
			container({ accent: DESTRUCTIVE }, [
				textBlock(
					md`**Delete the last ${plural(count, "message", "messages")} in this channel?**\nPinned messages are kept. You can't undo this.`,
				),
				row(
					button({
						label: deleteLabel,
						style: "danger",
						customId: confirmRoute.id(
							"go",
							String(count),
							user,
							at,
						),
					}),
					button({
						label: "Cancel",
						style: "secondary",
						customId: confirmRoute.id("no", "0", user, at),
					}),
				),
			]),
		]),
		{ visibility: ctx.surface === "text" ? "public" : "private" },
	);
}

type Answer = { go: boolean; count: number; user: string; at: number };

export const confirmRoute = route<Answer>({
	prefix: "UXPURGE",
	parse: ([what, count, user, at]) => {
		if ((what !== "go" && what !== "no") || !user || !at) return undefined;
		return {
			go: what === "go",
			count: Number(count),
			user,
			at: parseInt(at, 36),
		};
	},
	async handle(ctx, { go, count, user, at }) {
		if (ctx.user.id !== user)
			return reply(
				md`Only ${mention({ user, ping: false })} can answer this. To delete messages yourself, use ${await commandRef(ctx, "purge", "purge")}.`,
				{ visibility: "private" },
			);
		if (ctx.now() - at > CONFIRM_FOR_MS)
			return result(
				md`This confirmation expired after 5 minutes, so nothing was deleted. To try again, use ${await commandRef(ctx, "purge", "purge")}.`,
			);
		if (!go) return result(raw("Canceled. Nothing was deleted."));
		const no =
			(await denied(ctx, runner, "delete messages")) ??
			(await botDenied(ctx));
		if (no) return fail(no);
		return result(await purge(ctx, count));
	},
});

/** Deletes the channel's last `count` messages but the confirmation and pinned ones. */
async function purge(ctx: Ctx, count: number): Promise<Text> {
	const channel = ctx.channelId;
	const confirmation = ctx.message?.id;
	const latest = (
		await ctx.discord.messages(channel, Math.min(count + 1, 100))
	)
		.filter((m) => m.id !== confirmation)
		.slice(0, count);
	const toDelete = latest.filter((m) => !m.pinned);
	const kept = latest.length - toDelete.length;
	const oldest = ctx.now() - BULK_MAX_AGE;
	const recent = toDelete.filter((m) => snowflakeTime(m.id) > oldest);
	await ctx.discord.deleteMessages(
		channel,
		recent.map((m) => m.id),
	);
	// Discord deletes older ones only one at a time
	for (const old of toDelete.filter((m) => snowflakeTime(m.id) <= oldest))
		await ctx.discord.deleteMessages(channel, [old.id]);
	const keptText = kept
		? ` Kept ${plural(kept, "pinned message", "pinned messages")}.`
		: "";
	return md`<:success:508840840416854026> Deleted ${plural(toDelete.length, "message", "messages")} in this channel.${raw(keptText)}`;
}

/** `purge` with the sample's confirmation; its name, arguments and docs stay. */
export function purgeSample(original: Command): Command {
	return {
		...original,
		requires: { guild: true },
		textRequires: { guild: true },
		run,
	};
}
