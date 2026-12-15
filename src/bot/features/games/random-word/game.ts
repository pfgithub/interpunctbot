// Randomword: the bot posts a picture of a word, and the first to type it in the next 10
// seconds wins a trophy. Trophies are kept in memory, per process, until a restart; five
// of them buy a custom word (slash only).

import fs from "node:fs";
import {
	answerFirst,
	slashMention,
	none,
	raw,
	reply,
	type Ctx,
	type Response,
} from "../../../framework";
import { appPath } from "../../../../paths";
import { gameEnded, gameStarted } from "../../../../observability/metrics";
import { countEvent } from "../../../../observability/command-usage";

const GUESS_MS = 10_000;
const CUSTOM_WORD_COST = 5;
/**
 * Each member's trophies, and the bot's own (for the words nobody typed in time), kept in
 * memory by the bot process until it restarts (the games feature creates it).
 */
export type Trophies = { members: Map<string, number>; bot: number };

export const createTrophies = (): Trophies => ({ members: new Map(), bot: 0 });

/** One more trophy for member `id`; their count now. */
function addTrophy(trophies: Trophies, id: string): number {
	const n = (trophies.members.get(id) ?? 0) + 1;
	trophies.members.set(id, n);
	return n;
}
const shown = (n: number) => (n === 0 ? "0" : "🏆".repeat(n));

// loaded on first use: the list is large and most processes never need it
let words: string[] | undefined;
function pickWord(random: number): string {
	// one word per line
	words ??= fs
		.readFileSync(appPath("src/bot/features/games/words.txt"), "utf-8")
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
	const say = (text: string) =>
		ctx.discord.send(ctx.channelId, { text: raw(text) });
	let answer: Response = none;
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
		answer = reply("Sending your custom word", { visibility: "private" });
	} else if (ctx.surface !== "text")
		answer = reply("✓", { visibility: "private" });
	return answerFirst(answer, () => play(ctx, say, custom, trophies));
}

async function play(
	ctx: Ctx,
	say: (text: string) => Promise<unknown>,
	custom: string | undefined,
	trophies: Trophies,
): Promise<void> {
	if (custom !== undefined)
		await say(
			`<@${ctx.user.id}> used ${slashMention("play").markdown} with a custom word`,
		);

	const word = custom ?? pickWord(ctx.random());
	let image: Uint8Array;
	try {
		image = await picture(word);
	} catch (e) {
		// no game: a custom word's trophies go back
		if (custom !== undefined)
			trophies.members.set(
				ctx.user.id,
				(trophies.members.get(ctx.user.id) ?? 0) + CUSTOM_WORD_COST,
			);
		throw e;
	}
	await ctx.discord.send(ctx.channelId, {
		text: raw("Quick, type the word!"),
		files: [{ name: "type.png", data: image, contentType: "image/png" }],
	});
	gameStarted("randomword");
	const start = ctx.now();
	// guesses are matched on the messages' text (Message Content intent)
	countEvent("message_content", "word_game", ctx.guild?.id);
	let guessed = false;
	const collector = ctx.collect.messages({
		time: GUESS_MS,
		async on(msg) {
			if (guessed || msg.content.toLowerCase() !== word.toLowerCase())
				return;
			guessed = true;
			collector.end();
			gameEnded("randomword", "won");
			countEvent("message_content", "word_game_guess", ctx.guild?.id);
			const time = ctx.now() - start;
			const n = addTrophy(trophies, msg.author.id);
			await say(
				`<@${msg.author.id}> typed it first, in ${time}ms, and gets a trophy.` +
					(n > 1
						? "\nTheir trophies since I restarted: " + shown(n)
						: ""),
			);
			await ctx.discord.react(ctx.channelId, msg.id, "🏆");
		},
		async end() {
			if (guessed) return;
			gameEnded("randomword", "nobody");
			const n = ++trophies.bot;
			await say(word);
			await say(
				"Nobody typed it in time, so I get the trophy.\nMy trophies since I restarted: " +
					shown(n),
			);
		},
	});
	// only now that the collector listens: a guess that arrives while this request is in
	// flight isn't missed
	await ctx.discord.typing(ctx.channelId);
}
