// Randomword: the bot posts a picture of a word in a box, and the first to type it in the
// next 10 seconds wins a trophy; the result is a reply to the picture. Trophies are kept in
// memory, per process, until a restart; five of them buy a custom word (slash only).

import fs from "node:fs";
import {
	answerFirst,
	container,
	escapeNoPings as safe,
	gallery,
	layout,
	noAnswer,
	raw,
	reply,
	textBlock,
	type Ctx,
	type Response,
} from "../../../framework";
import type { MessageId } from "../../../../lib/snowflake";
import { appPath } from "../../../../paths";
import { gameEnded, gameStarted } from "../../../../observability/bot-metrics";

const GUESS_MS = 10_000;
const CUSTOM_WORD_COST = 5;
/**
 * Each member's trophies, and the bot's own (for the words nobody typed in time), kept in
 * memory by the bot process until it restarts (the games feature creates it).
 */
export type Trophies = { members: Map<string, number>; bot: number };

export const createTrophies = (): Trophies => ({ members: new Map(), bot: 0 });

/** `count` more trophies for member `id`; their count now. */
function addTrophies(trophies: Trophies, id: string, count: number): number {
	const n = (trophies.members.get(id) ?? 0) + count;
	trophies.members.set(id, n);
	return n;
}
const shown = (n: number) => (n === 0 ? "0" : "🏆".repeat(n));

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
	trophies: Trophies,
): Promise<Response> {
	let answer: Response = noAnswer;
	if (custom !== undefined) {
		const have = trophies.members.get(ctx.user.id) ?? 0;
		if (have < CUSTOM_WORD_COST)
			return reply(
				`You need ${CUSTOM_WORD_COST} trophies to set the word.`,
				{
					visibility: "private",
				},
			);
		trophies.members.set(ctx.user.id, have - CUSTOM_WORD_COST);
		answer = reply(
			`Your word is on its way. It costs ${CUSTOM_WORD_COST} trophies.`,
			{ visibility: "private" },
		);
	} else if (ctx.surface !== "text")
		answer = reply("✓", { visibility: "private" });
	return answerFirst(answer, () => play(ctx, custom, trophies));
}

async function play(
	ctx: Ctx,
	custom: string | undefined,
	trophies: Trophies,
): Promise<void> {
	const word = custom ?? pickWord(ctx.random());
	let image: Uint8Array;
	try {
		image = await picture(word);
	} catch (e) {
		// no game: a custom word's trophies go back
		if (custom !== undefined)
			addTrophies(trophies, ctx.user.id, CUSTOM_WORD_COST);
		throw e;
	}
	const start = ctx.now();
	const by =
		custom === undefined
			? ""
			: `\n-# <@${ctx.user.id}> picked this word for ${CUSTOM_WORD_COST} trophies.`;
	const prompt = await ctx.discord.send(
		ctx.channelId,
		layout(
			[
				container({}, [
					textBlock(
						raw(
							`### Random Word\nQuick, type the word in the picture! The first to type it gets a trophy.\nTime's up <t:${Math.ceil((start + GUESS_MS) / 1000)}:R>.${by}`,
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
						description: "The word to type",
					},
				],
			},
		),
	);
	const say = (text: string) => answerTo(ctx, prompt.id, text);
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
			const n = addTrophies(trophies, msg.author.id, 1);
			await say(
				`🏆 <@${msg.author.id}> typed **${safe(word)}** first, in ${(time / 1000).toFixed(1)} seconds, and gets a trophy.` +
					(n > 1
						? "\n-# Their trophies since I restarted: " + shown(n)
						: ""),
			);
			await ctx.discord.react(ctx.channelId, msg.id, "🏆");
		},
		async end() {
			if (guessed) return;
			gameEnded("randomword", "nobody");
			const n = ++trophies.bot;
			await say(
				`Time's up: the word was **${safe(word)}**. Nobody typed it in time, so I get the trophy.\n-# My trophies since I restarted: ` +
					shown(n),
			);
		},
	});
	// only now that the collector listens: a guess that arrives while this request is in
	// flight isn't missed
	await ctx.discord.typing(ctx.channelId);
}

/** The result, as a reply to the picture (a plain message if the picture is gone). */
async function answerTo(
	ctx: Ctx,
	prompt: MessageId,
	text: string,
): Promise<void> {
	await ctx.discord
		.send(ctx.channelId, { text: raw(text), replyTo: prompt })
		.catch(() => ctx.discord.send(ctx.channelId, { text: raw(text) }));
}
