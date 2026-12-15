// Sample: `purge` with a confirmation (plans/ux-style.md, "Destructive actions"). The
// command checks everything it can, then asks; Delete does the work and the confirmation
// becomes the result; Cancel and an expired confirmation say nothing was deleted. Only the
// member who asked can answer. The confirmation is private on slash and public on text.

import { snowflakeTime } from "../../../src/lib/snowflake";
import {
	askedBy,
	checkAnswer,
	confirmation,
	denial,
	fail,
	finished,
	md,
	raw,
	readAsked,
	reply,
	route,
	type Command,
	type Ctx,
	type InServer,
	type Response,
	type Text,
} from "../../../src/bot/framework";
import { commandRef } from "../../../src/bot/framework/naming";
import { emoji } from "../../../src/bot/framework";

const DAY = 24 * 60 * 60 * 1000;
/** Discord refuses bulk deletes of messages older than 14 days; 13 leaves a margin */
const BULK_MAX_AGE = 13 * DAY;

const runner: InServer = { guild: true, runner: ["manage_messages_here"] };

const plural = (n: number, one: string, many: string) =>
	`${n} ${n === 1 ? one : many}`;

/** Why the member or the bot can't delete messages here; undefined if both can. */
async function refused(ctx: Ctx): Promise<Text | undefined> {
	return (
		(await denial(ctx, runner, "delete messages")) ??
		(await denial(ctx, { bot: ["manage_messages"] }, "delete messages"))
	);
}

async function run(
	ctx: Ctx,
	args: { [name: string]: unknown },
): Promise<Response> {
	const no = await refused(ctx);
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
	const messages = plural(count, "message", "messages");
	const asked = askedBy(ctx);
	return reply(
		confirmation({
			question: `Delete the last ${messages} in this channel?`,
			detail: "Pinned messages are kept.",
			action: `Delete ${messages}`,
			confirm: {
				customId: confirmRoute.id("go", String(count), ...asked),
			},
			cancel: { customId: confirmRoute.id("no", "0", ...asked) },
		}),
		{ visibility: ctx.surface === "text" ? "public" : "private" },
	);
}

type Answer = { go: boolean; count: number; user: string; at: number };

export const confirmRoute = route<Answer>({
	prefix: "UXPURGE",
	parse: ([what, count, user, at]) => {
		const asked = readAsked(user, at);
		if ((what !== "go" && what !== "no") || !asked) return undefined;
		return { go: what === "go", count: Number(count), ...asked };
	},
	async handle(ctx, answer) {
		const early = checkAnswer(ctx, answer, {
			use: md`use ${await commandRef(ctx, "purge", "purge")}`,
			does: "delete messages",
			nothing: "nothing was deleted",
		});
		if (early) return early;
		if (!answer.go) return finished("Canceled. Nothing was deleted.");
		const no = await refused(ctx);
		if (no) return fail(no);
		return finished(await purge(ctx, answer.count));
	},
});

/** Deletes the channel's last `count` messages but the confirmation and pinned ones. */
async function purge(ctx: Ctx, count: number): Promise<Text> {
	const channel = ctx.channelId;
	const asking = ctx.message?.id;
	const latest = (
		await ctx.discord.messages(channel, Math.min(count + 1, 100))
	)
		.filter((m) => m.id !== asking)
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
	return md`${raw(emoji("success"))} Deleted ${plural(toDelete.length, "message", "messages")} in this channel.${raw(keptText)}`;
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
