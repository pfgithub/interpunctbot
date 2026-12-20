// Randomword: the bot posts a picture of a word in a box, and the first to type it in the
// next 10 seconds wins a trophy; the result is a reply to the picture. Trophies are kept per
// server (trophies.ts); five of them buy a custom word (slash only), taken once its picture
// is posted. On slash, the picture is the command's answer, so Discord shows who used /play.

import fs from "node:fs";
import {
	answerFirst,
	container,
	fixedText,
	gallery,
	joinText,
	layout,
	mention,
	noAnswer,
	reply,
	textBlock,
	type Ctx,
	type Response,
	type Text,
	type View,
} from "../../../framework";
import type { MessageId } from "../../../../lib/snowflake";
import { appPath } from "../../../../paths";
import { gameEnded, gameStarted } from "../../../../observability/bot-metrics";
import { escapedNoPings } from "../shared/text";
import { addTrophies, spendTrophies, trophiesOf } from "./trophies";

const GUESS_MS = 10_000;
const CUSTOM_WORD_COST = 5;

// loaded on first use: the list is large and most processes never need it
let words: string[] | undefined;
function pickWord(random: number): string {
	// one word per line
	words ??= fs
		.readFileSync(
			appPath("src/bot/features/games/random-word/words.txt"),
			"utf-8",
		)
		.split("\n")
		.filter((w) => w !== "");
	return words[(random * words.length) >> 0]!; // words.txt isn't empty
}

/** An image of the word, so it can't be copied: dummyimage.com draws it. */
async function picture(word: string): Promise<Uint8Array> {
	const res = await fetch(
		"https://dummyimage.com/400x100/000/fff.png&text=" +
			encodeURIComponent(word),
	);
	if (!res.ok) throw new Error("dummyimage.com: HTTP " + res.status);
	return new Uint8Array(await res.arrayBuffer());
}

export async function randomWord(
	ctx: Ctx,
	custom: string | undefined,
): Promise<Response> {
	// the trophies are taken once the picture is posted (paid): a picture that can't be
	// drawn or posted costs nothing
	if (custom !== undefined) {
		const guild = ctx.guild?.id;
		if (
			guild === undefined ||
			(await trophiesOf(guild, ctx.user.id)) < CUSTOM_WORD_COST
		)
			return reply(
				ctx.t.games.randomWord.needTrophies(CUSTOM_WORD_COST),
				{ visibility: "private" },
			);
	}
	if (ctx.surface === "slash") {
		// the picture is the answer: the guesses are collected once it's sent
		const round = await prepare(ctx, custom);
		let prompt: MessageId | undefined;
		return answerFirst(
			reply(round.view, {
				onSent: async (sent) => {
					prompt = sent.messageId;
				},
			}),
			async () => {
				if (await paid(ctx, custom, prompt))
					await collect(ctx, round, () => prompt);
			},
		);
	}
	// the picker's Start: its answer only says it started; the text command's has none
	const answer =
		ctx.surface === "text"
			? noAnswer
			: reply(fixedText("✓"), { visibility: "private" });
	return answerFirst(answer, () => play(ctx, custom));
}

/** A word to type, with its picture drawn and when its time started. */
type Round = { word: string; start: number; view: View };

/** The word and its picture. */
async function prepare(ctx: Ctx, custom: string | undefined): Promise<Round> {
	const word = custom ?? pickWord(ctx.random());
	const image = await picture(word);
	const start = ctx.now();
	// posted for everyone: in the server's language
	const rw = ctx.guildT.games.randomWord;
	const view = layout(
		[
			container({}, [
				textBlock(
					joinText(
						[
							rw.prompt(Math.ceil((start + GUESS_MS) / 1000)),
							...(custom === undefined
								? []
								: [
										rw.pickedBy(
											at(ctx.user.id),
											CUSTOM_WORD_COST,
										),
									]),
						],
						"\n",
					),
				),
				gallery(["attachment://type.png"]),
			]),
		],
		{
			files: [
				{
					name: "type.png",
					data: image,
					contentType: "image/png",
					description: rw.picture,
				},
			],
		},
	);
	return { word, start, view };
}

const at = (id: string) => mention({ user: id, ping: false });

/** Posts the picture in the channel, then takes guesses. */
async function play(ctx: Ctx, custom: string | undefined): Promise<void> {
	const round = await prepare(ctx, custom);
	const prompt = await ctx.discord.send(ctx.channelId, round.view);
	if (await paid(ctx, custom, prompt.id))
		await collect(ctx, round, () => prompt.id);
}

/**
 * Takes a custom word's trophies, now that its picture is posted (`prompt`; undefined when
 * Discord didn't take it). False when there is no picture, or, said under the picture, when
 * the trophies were spent on something else since the command was checked: then nobody
 * plays the word.
 */
async function paid(
	ctx: Ctx,
	custom: string | undefined,
	prompt: MessageId | undefined,
): Promise<boolean> {
	if (custom === undefined) return true;
	if (prompt === undefined) return false;
	const guild = ctx.guild?.id;
	if (
		guild !== undefined &&
		(await spendTrophies(guild, ctx.user.id, CUSTOM_WORD_COST))
	)
		return true;
	await answerTo(ctx, prompt, ctx.guildT.games.randomWord.spentMeanwhile);
	return false;
}

/**
 * Takes guesses for GUESS_MS once the picture is out, then says who typed it first (as a
 * reply to the picture, `prompt`, when its id is known).
 */
async function collect(
	ctx: Ctx,
	{ word, start }: Round,
	prompt: () => MessageId | undefined,
): Promise<void> {
	const rw = ctx.guildT.games.randomWord;
	const say = (text: Text) => answerTo(ctx, prompt(), text);
	const guild = ctx.guild?.id;
	gameStarted("randomword");
	// guesses are matched on the messages' text (Message Content intent)
	ctx.count("message_content", "word_game");
	let guessed = false;
	const collector = ctx.collect.messages({
		ends: { afterMs: GUESS_MS },
		async on(msg) {
			if (guessed || msg.content.toLowerCase() !== word.toLowerCase())
				return;
			guessed = true;
			collector.end();
			gameEnded("randomword", "won");
			ctx.count("message_content", "word_game_guess");
			const time = ctx.now() - start;
			const n =
				guild === undefined
					? undefined
					: await addTrophies(guild, msg.author.id, 1);
			await say(
				joinText(
					[
						rw.typedFirst(
							at(msg.author.id),
							escapedNoPings(word),
							time,
						),
						...(n !== undefined && n > 1
							? [rw.theirTrophies(n)]
							: []),
					],
					"\n",
				),
			);
			await ctx.discord.react(ctx.channelId, msg.id, "🏆");
		},
		async end() {
			if (guessed) return;
			gameEnded("randomword", "nobody");
			const me = ctx.guilds.botUserId;
			const n =
				guild === undefined || me === undefined
					? undefined
					: await addTrophies(guild, me, 1);
			await say(
				joinText(
					[
						rw.nobody(escapedNoPings(word)),
						...(n === undefined ? [] : [rw.myTrophies(n)]),
					],
					"\n",
				),
			);
		},
	});
	// only now that the collector listens: a guess that arrives while this request is in
	// flight isn't missed
	await ctx.discord.typing(ctx.channelId);
}

/** The result, as a reply to the picture (a plain message if the picture is gone or unknown). */
async function answerTo(
	ctx: Ctx,
	prompt: MessageId | undefined,
	text: Text,
): Promise<void> {
	if (prompt === undefined) {
		await ctx.discord.send(ctx.channelId, { text });
		return;
	}
	await ctx.discord
		.send(ctx.channelId, { text, replyTo: prompt })
		.catch(() => ctx.discord.send(ctx.channelId, { text }));
}
