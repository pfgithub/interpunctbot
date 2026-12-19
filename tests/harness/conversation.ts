// A test's side of a conversation with the bot: send a text command and read what the bot
// answered, or press a button and wait for its answer.

import type {
	FakeChannel,
	FakeDiscord,
	FakeMessage,
	FakeUser,
	RecordedCall,
} from "../../sim/fake-discord";
import { idNamed, textOf } from "./layout";
import { ROUTES } from "../../sim/fake-discord/route-names";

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
	/** more of the message, as userSends takes it (a message_reference, …) */
	extra?: Partial<FakeMessage>,
): Promise<RecordedCall[]> {
	const start = discord.mark();
	discord.userSends(channel, user, text, extra);
	await discord.barrier(channel);
	return discord.callsSince(
		start,
		(c) =>
			c.route === ROUTES.postMessage && c.params.channel === channel.id,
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

/**
 * Gives up a game, or claims its win (`answer: "claim"`): `user` presses `customId` on the
 * game's message `game` (its Give Up, or a move out of turn), then `answer` on the message
 * only they see that it answers with (games/shared/forfeit.ts). Resolves once the game's
 * message is edited, with the private offer and the answer to the second press.
 */
export async function forfeitGame(
	discord: FakeDiscord,
	game: FakeMessage,
	user: FakeUser,
	customId: string,
	answer: "give_up" | "claim" = "give_up",
): Promise<{ offer: any; answer: any }> {
	const ix = discord.clickButton(game, user, customId);
	const offer = await discord.waitForInteractionResponse(ix);
	const confirmation = discord.replyMessage(ix);
	const mark = discord.mark();
	const answered = await pressComponent(
		discord,
		confirmation,
		user,
		idNamed(confirmation, answer),
	);
	await discord.waitForCall(
		(c) => c.route === ROUTES.editMessage && c.params.message === game.id,
		{ after: mark },
	);
	return { offer, answer: answered };
}
