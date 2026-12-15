// Randomword: the bot posts a picture of a word, and the first to type it in the next 10
// seconds wins a trophy. Trophies are kept in memory, per process, until a restart; five
// of them buy a custom word (slash only).

import fs from "node:fs";
import {
	answerFirst,
	docsUsage,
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
/** the bot's own trophies are counted under this key */
const BOT = "MEMEME";

const trophies = new Map<string, number>();
const addTrophy = (id: string) => {
	const n = (trophies.get(id) ?? 0) + 1;
	trophies.set(id, n);
	return n;
};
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
): Promise<Response> {
	if (custom !== undefined && ctx.surface === "text")
		return await docsUsage(ctx, "/help/fun/randomword");
	const say = (text: string) =>
		ctx.discord.send(ctx.channelId, { text: raw(text) });
	let answer: Response = none;
	if (custom !== undefined) {
		const have = trophies.get(ctx.user.id) ?? 0;
		if (have < CUSTOM_WORD_COST)
			return reply("You need 5 trophies to set the word.", {
				visibility: "private",
			});
		trophies.set(ctx.user.id, have - CUSTOM_WORD_COST);
		answer = reply("Sending your custom word", { visibility: "private" });
	} else if (ctx.surface !== "text")
		answer = reply("✓", { visibility: "private" });
	return answerFirst(answer, () => play(ctx, say, custom));
}

async function play(
	ctx: Ctx,
	say: (text: string) => Promise<unknown>,
	custom: string | undefined,
): Promise<void> {
	if (custom !== undefined)
		await say(`<@${ctx.user.id}> used /randomword with a custom word`);

	const word = custom ?? pickWord(ctx.random());
	let image: Uint8Array;
	try {
		image = await picture(word);
	} catch (e) {
		// no game: a custom word's trophies go back
		if (custom !== undefined)
			trophies.set(
				ctx.user.id,
				(trophies.get(ctx.user.id) ?? 0) + CUSTOM_WORD_COST,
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
			const n = addTrophy(msg.author.id);
			await say(
				`Congrats <@${msg.author.id}>, you typed it first in ${time}ms.` +
					(n > 1
						? "\nYour trophies this session: " + shown(n)
						: " Here is your prize: 🏆"),
			);
			await ctx.discord.react(ctx.channelId, msg.id, "🏆");
		},
		async end() {
			if (guessed) return;
			gameEnded("randomword", "nobody");
			const n = addTrophy(BOT);
			await say(word);
			await say("Ha! I win\nMy trophy collection: " + shown(n));
		},
	});
	// only now that the collector listens: a guess that arrives while this request is in
	// flight isn't missed
	await ctx.discord.typing(ctx.channelId);
}
