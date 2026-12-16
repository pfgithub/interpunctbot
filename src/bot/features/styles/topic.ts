// What every style sample topic (`ip!styles`, index.ts) shares: the Topic it is, the label
// above each sample, posting in the command's channel, and a role to show.

import { highestFirst } from "../../../lib/role-order";
import { everyoneRole, type MessageId } from "../../../lib/snowflake";
import {
	funOn,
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
import { plainOf } from "../../framework";

/** What each topic's buttons and posts need: in a server, fun on, as for every fun command. */
export const samplesRequire: InServer = { ...funOn, guild: true };

/** A topic: its summary in the list, and what posting its samples does. */
export type Topic = {
	summary: Localized<Plain>;
	/** posts the samples; the answer is the text command's own reply, if any */
	post(ctx: GuildCtx): Promise<Response>;
};

/** The subtext line that says which sample a message is: `-# styles embeds · 2. …`. */
export function sampleLabel(
	t: Catalog,
	topic: string,
	n: number,
	what: Plain,
): Text {
	return t.styles.sampleLabel(topic, n, plainOf(what));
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
