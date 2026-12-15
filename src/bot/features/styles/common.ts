// Shared pieces of the style samples (`ip!styles`, index.ts): the label above each sample,
// sending to the command's channel, and images on Discord's CDN (no other hosts).

import {
	MARKERS,
	md,
	type Ctx,
	type GuildCtx,
	type InServer,
	type Response,
	type Text,
	type View,
} from "../../framework";
import { emoji } from "../../framework";

/** What each topic's buttons and posts need: fun on, as for every fun command. */
export const funOn: InServer = { guild: true, fun: true };

/** A topic: its summary in the list, and what posting its samples does. */
export type Topic = {
	summary: string;
	/** posts the samples; the answer is the text command's own reply, if any */
	post(ctx: GuildCtx): Promise<Response>;
};

/** The subtext line that says which sample a message is: `-# styles embeds · 2. …`. */
export function label(topic: string, n: number, what: string): Text {
	return md`-# styles ${topic} · ${String(n)}. ${what}`;
}

/** Posts a message in the command's channel (not a reply: no mention before it). */
export function send(ctx: Ctx, view: View): Promise<{ id: string }> {
	return ctx.discord.send(ctx.channelId, view);
}

/** A role for a sample: the server's highest role other than @everyone, if it has one. */
export function someRole(ctx: GuildCtx): string | undefined {
	const guild = ctx.guild.id; // the command requires a server
	return ctx.guilds
		.roles(guild)
		.filter((r) => r.id !== guild)
		.sort((a, b) => b.position - a.position)[0]?.id;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The id of a custom emoji written as `<:name:id>`. */
function emojiId(markup: string): string {
	const id = /^<a?:\w+:(\d+)>$/.exec(markup)?.[1];
	if (!id) throw new Error("not a custom emoji: " + markup);
	return id;
}

/** Images on Discord's CDN: the default avatars and the bot's emojis. */
export const cdn = {
	/** one of Discord's six default avatars (0–5), 256 pixels */
	avatar: (n: number) => `https://cdn.discordapp.com/embed/avatars/${n}.png`,
	emoji: (markup: string, size = 128) =>
		`https://cdn.discordapp.com/emojis/${emojiId(markup)}.${markup.startsWith("<a:") ? "gif" : "png"}?size=${size}`,
};

/** The reply markers (src/bot/framework/errors.ts), as custom emojis. */
export const markers = {
	success: MARKERS.success[0],
	warning: MARKERS.warning[0],
	error: MARKERS.error[0],
};

/** The bot's animated loading emoji, as debug and eval use it. */
export const LOADING = emoji("loading");
