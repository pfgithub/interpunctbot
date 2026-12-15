// Trivia: a multiple-choice question from opentdb.com; the channel answers with reactions
// for 20 seconds, and the message then shows the correct answer and who got it, fastest
// first.

import { botNeeds } from "../shared/permissions";
import type * as d from "discord-api-types/v10";
import {
	answerFirst,
	escapeNoPings as safe,
	fail,
	noAnswer,
	raw,
	reply,
	Text,
	type Ctx,
	type Response,
} from "../../../framework";
import {
	arrayOf,
	number,
	object,
	string,
	type Infer,
} from "../../../../db/stored-json";
import { repeatEdits } from "../../../../lib/repeat-edits";
import { humanList } from "../../../../lib/text";
import { gameEnded, gameStarted } from "../../../../observability/bot-metrics";

/** A question as opentdb.com sends it (the fields this game shows). */
const QUESTION = object({
	category: string,
	difficulty: string,
	question: string,
	correct_answer: string,
	incorrect_answers: arrayOf(string),
});
type Question = Infer<typeof QUESTION>;

/** opentdb.com's answer: `response_code` 0 and one question, or another code and none. */
const RESPONSE = object(
	{ response_code: number },
	{ results: arrayOf(QUESTION) },
);

/** the trivia help page, linked from the permission errors */

const ANSWER_MS = 20_000;
/** the "Time Left" edits stop after this, if the answers haven't closed by then */
const EDIT_FOR_MS = 30_000;

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
/** An answer's emoji: its first letter or digit, or *️⃣. */
function firstCharacterEmoji(answer: string): string {
	const c = answer.charAt(0).toLowerCase();
	if (/^[0-9]$/.test(c)) return c + "️⃣";
	const i = LETTERS.indexOf(c);
	if (c && i !== -1) return String.fromCodePoint(0x1f1e6 + i);
	return "*️⃣";
}
/** 🇦 🇧 🇨 …, when two answers start with the same character */
const inOrder = (i: number) => String.fromCodePoint(0x1f1e6 + i);

/** how long opentdb.com may take to answer */
const FETCH_TIMEOUT_MS = 10_000;

async function fetchQuestion(): Promise<Question | undefined> {
	const http = await fetch(
		"https://opentdb.com/api.php?amount=1&encode=url3986",
		{ signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) },
	).catch((e: unknown) => {
		// slow to answer: like any other answer without a question
		if (e instanceof DOMException && e.name === "TimeoutError")
			return undefined;
		throw e;
	});
	// busy or down (it answers 429 when asked too often): not a bot error
	if (!http?.ok) return undefined;
	// an answer that isn't a question (out of questions, rate limited (code 5), or not
	// opentdb's shape): not a bot error
	const res = RESPONSE(await http.json(), "opentdb", []);
	const q = res?.results?.[0];
	if (res?.response_code !== 0 || !q) return undefined;
	// encode=url3986: every string is percent-encoded
	const decode = decodeURIComponent;
	return {
		category: decode(q.category),
		difficulty: decode(q.difficulty),
		question: decode(q.question),
		correct_answer: decode(q.correct_answer),
		incorrect_answers: q.incorrect_answers.map(decode),
	};
}

const emojiOf = (e: d.APIPartialEmoji) =>
	e.id ? `${e.name}:${e.id}` : e.name!;

export async function trivia(ctx: Ctx): Promise<Response> {
	const refused =
		(await botNeeds(ctx, "add_reactions", "play trivia")) ??
		(await botNeeds(
			ctx,
			"manage_messages",
			"remove people's reactions in trivia",
		));
	if (refused) return refused;
	await ctx.discord.typing(ctx.channelId);
	const question = await fetchQuestion();
	if (!question)
		return fail(
			raw(
				"Couldn't get a trivia question right now. Try again in a few seconds.",
			),
		);

	const answers = [question.correct_answer, ...question.incorrect_answers]
		.sort()
		.map((name) => ({ name, emoji: firstCharacterEmoji(name) }));
	if (new Set(answers.map((a) => a.emoji)).size !== answers.length)
		answers.forEach((a, i) => (a.emoji = inOrder(i)));

	// the game is played in the channel after the answer
	const answer =
		ctx.surface === "text"
			? noAnswer
			: reply("✓", { visibility: "private" });
	return answerFirst(answer, () => play(ctx, question, answers));
}

/** The question, its answers and, once answering closed, the answer and who got it; before, the time left. */
function questionText(
	question: Question,
	answers: { name: string; emoji: string }[],
	winners: string[] | undefined,
	msLeft: number,
): string {
	const list = answers
		.map(({ name, emoji }) => `> ${emoji} - ${safe(name)}`)
		.join("\n");
	const correct = answers.find((a) => a.name === question.correct_answer)!;
	const footer = winners
		? `**Correct Answer**: ${correct.emoji} - ${safe(correct.name)}
**Winners**: ${humanList(
				winners.map((w) => `<@${w}>`),
				"and",
				"nobody",
			)}`
		: `**Time Left**: ${(msLeft / 1000).toFixed(0)}s`;
	return `
**Question**: ${safe(question.question)}
**Answers**:
${list}
${footer}`;
}

/** Who picked the correct answer, fastest first. */
function winnersOf(
	picks: ReadonlyMap<string, { name: string; time: number }>,
	correct: string,
): string[] {
	return [...picks]
		.filter(([, p]) => p.name === correct)
		.sort(([, a], [, b]) => a.time - b.time)
		.map(([id]) => id);
}

/** Posts the question, collects the answers for 20 seconds and shows the winners. */
async function play(
	ctx: Ctx,
	question: Question,
	answers: { name: string; emoji: string }[],
): Promise<void> {
	const header = `Trivia questions from <https://opentdb.com/>
**Category**: ${safe(question.category)}
**Difficulty**: ${safe(question.difficulty)}`;
	const channel = ctx.channelId;
	gameStarted("trivia");
	const game = await ctx.discord.send(channel, {
		text: raw(
			header +
				"\n> When the question appears, react with the correct answer before the time runs out.",
		),
	});

	const picks = new Map<
		string,
		{ name: string; emoji: string; time: number }
	>();
	/** set once answering has closed */
	let winners: string[] | undefined;
	let start = ctx.now();
	let edits: { end(): void } | undefined = undefined;
	const show = () =>
		ctx.discord.edit(channel, game.id, {
			// the winners are pinged
			text: new Text(
				header +
					questionText(
						question,
						answers,
						winners,
						start + ANSWER_MS - ctx.now(),
					),
				{ users: winners ?? [], roles: [], everyone: false },
			),
		});

	const botId = ctx.guilds.botUserId;
	// answering closes ANSWER_MS after the question appears (below)
	const answering = ctx.collect.reactions(game.id, {
		async on(r) {
			if (winners || r.user_id === botId || r.member?.user.bot) return;
			const emoji = emojiOf(r.emoji);
			const picked = answers.find((a) => a.emoji === r.emoji.name);
			if (!picked) {
				await ctx.discord.removeReaction(
					channel,
					game.id,
					emoji,
					r.user_id,
				);
				return;
			}
			const previous = picks.get(r.user_id);
			picks.set(r.user_id, { name: picked.name, emoji, time: ctx.now() });
			if (previous)
				await ctx.discord.removeReaction(
					channel,
					game.id,
					previous.emoji,
					r.user_id,
				);
		},
		async end() {
			edits?.end();
			winners = winnersOf(picks, question.correct_answer);
			gameEnded("trivia", winners.length ? "won" : "nobody");
			await show();
		},
	});
	try {
		for (const a of answers)
			await ctx.discord.react(channel, game.id, a.emoji);
		start = ctx.now();
		await show();
	} finally {
		// the time starts once the answers' reactions are there and the question shows
		answering.endIn(ANSWER_MS);
	}
	const interval = repeatEdits(async () => {
		if (winners) return;
		await show();
		if (start + EDIT_FOR_MS - ctx.now() < 0) interval.end();
	});
	edits = interval;
}
