// What every style sample topic (`ip!styles`, index.ts) shares: the Topic and Sample they
// are, the label on each sample, posting in the command's channel, and a role to show.

import { highestFirst } from "../../../lib/role-order";
import { everyoneRole, type MessageId } from "../../../lib/snowflake";
import {
	funOn,
	noAnswer,
	type Catalog,
	type Ctx,
	type Localized,
	type GuildCtx,
	type InServer,
	type Plain,
	type Response,
	type Text,
	type View,
} from "../../framework";

/** What each topic's buttons and posts need: in a server, fun on, as for every fun command. */
export const samplesRequire: InServer = { ...funOn, guild: true };

/**
 * A sample: what it shows (its label after the number), and posting it, one message for
 * each command. `label` is its subtext line, for a message that has room for it; the
 * answer is the text command's own reply, if any.
 */
export type Sample = {
	what: Plain | string;
	post(ctx: GuildCtx, label: Text): Promise<Response>;
};

/** A sample that is one message, posted as it is (`view`, with its label). */
export const messageSample = (
	what: Plain | string,
	view: (ctx: GuildCtx, label: Text) => View,
): Sample => ({
	what,
	async post(ctx, label) {
		await postSample(ctx, view(ctx, label));
		return noAnswer;
	},
});

/** A topic: its summary in the list, and its samples, in order, in `t`'s words. */
export type Topic = {
	summary: Localized<Plain>;
	samples(t: Catalog): readonly Sample[];
};

/** The subtext line that says which sample a message is: `-# styles embeds · 2. …`. */
export function sampleLabel(
	t: Catalog,
	topic: string,
	n: number,
	what: Plain | string,
): Text {
	return t.styles.sampleLabel(topic, n, what);
}

/** Posts a sample in the command's channel (not a reply: no mention before it). */
export function postSample(ctx: Ctx, view: View): Promise<{ id: MessageId }> {
	return ctx.discord.send(ctx.channelId, view);
}

/** A role for a sample: the server's highest role other than @everyone, if it has one. */
export function someRole(ctx: GuildCtx): string | undefined {
	const guild = ctx.guild.id; // the command requires a server
	return highestFirst(
		ctx.guilds.roles(guild).filter((r) => r.id !== everyoneRole(guild)),
	)[0]?.id;
}
