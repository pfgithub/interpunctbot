// Small helpers scenario tests share: route names, slash option builders, the bot's role,
// sending a text command and reading what the bot answered, and pressing a button.

import type {
	FakeChannel,
	FakeDiscord,
	FakeGuild,
	FakeMessage,
	FakeRole,
	FakeUser,
	RecordedCall,
} from "./fake-discord";
import { textOf } from "./layout";

/** The REST routes tests most often look for in `discord.calls`. */
export const ROUTES = {
	postMessage: "POST /channels/:channel/messages",
	editMessage: "PATCH /channels/:channel/messages/:message",
	deleteMessage: "DELETE /channels/:channel/messages/:message",
	callback: "POST /interactions/:interaction/:token/callback",
	putRole: "PUT /guilds/:guild/members/:user/roles/:role",
} as const;

/** Waits `ms` of wall-clock time: only for what has nothing to wait on (see tests/README.md). */
export const sleep = (ms: number): Promise<void> =>
	new Promise((r) => setTimeout(r, ms));

// slash command options, as Discord sends them
export const sub = (name: string, options: unknown[] = []) => ({
	type: 1,
	name,
	options,
});
export const group = (name: string, options: unknown[]) => ({
	type: 2,
	name,
	options,
});
export const str = (name: string, value: string) => ({ type: 3, name, value });
export const chan = (name: string, value: string) => ({
	type: 7,
	name,
	value,
});

/** The bot's own role in a guild ("inter·punct"). */
export function botRoleOf(guild: FakeGuild): FakeRole {
	const role = guild.roles.find((r) => r.name === "inter·punct");
	if (!role) throw new Error("the guild has no inter·punct role");
	return role;
}

/** A message the bot posted, as text: its content and its layout's texts (layout.ts textOf). */
const shownText = (c: RecordedCall): string => textOf(c.body);

/**
 * `user` sends `text` in `channel`; the bot's first message there in answer (matching
 * `match`, if given), as `render` shows it (its text by default), redacted.
 */
export async function replyTo(
	discord: FakeDiscord,
	channel: FakeChannel,
	user: FakeUser,
	text: string,
	opts: { match?: RegExp; render?: (c: RecordedCall) => string } = {},
): Promise<string> {
	const start = discord.mark();
	discord.userSends(channel, user, text);
	const reply = await discord.waitForBotMessage(channel, {
		after: start,
		...(opts.match && { match: opts.match }),
	});
	return discord.redact((opts.render ?? shownText)(reply));
}

/**
 * `user` sends `text` in `channel`; the messages the bot posted there for it, once it has
 * handled it (discord.barrier: its hooks and command have finished).
 */
export async function postsAnswering(
	discord: FakeDiscord,
	channel: FakeChannel,
	user: FakeUser,
	text: string,
): Promise<RecordedCall[]> {
	const start = discord.mark();
	discord.userSends(channel, user, text);
	await discord.barrier(channel);
	return discord.callsSince(
		start,
		(c) =>
			c.route === ROUTES.postMessage && c.params.channel === channel.id,
	);
}

/** postsAnswering, each as `render` shows it (its text by default), redacted. */
export async function repliesTo(
	discord: FakeDiscord,
	channel: FakeChannel,
	user: FakeUser,
	text: string,
	opts: { render?: (c: RecordedCall) => string } = {},
): Promise<string[]> {
	return (await postsAnswering(discord, channel, user, text)).map((c) =>
		discord.redact((opts.render ?? shownText)(c)),
	);
}

/** `user` presses the component `customId` on `msg`; the bot's answer (the `nth`, from 0). */
export async function pressComponent(
	discord: FakeDiscord,
	msg: FakeMessage,
	user: FakeUser,
	customId: string,
	opts: { nth?: number } = {},
): Promise<any> {
	const ix = discord.clickButton(msg, user, customId);
	return await discord.waitForInteractionResponse(ix, opts);
}
