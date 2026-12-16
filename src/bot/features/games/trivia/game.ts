// Trivia: a multiple-choice question from opentdb.com in the channel. Everyone answers with
// the answers' buttons for 20 seconds; each press is answered privately, so nobody sees
// what the others picked, and a member can change their pick until the time is up. Then
// the message shows the correct answer, who got it (fastest first) and how many picked
// each answer.
//
// The picks are kept in memory by the process that posted the question (the guild's
// process, which gets its button presses too): a restart loses them, and a press after it
// says the question has closed.

import {
	answerFirst,
	button,
	container,
	escapeNoPings as safe,
	fail,
	layout,
	markup,
	noAnswer,
	raw,
	reply,
	route,
	row,
	slashMention,
	textBlock,
	type Ctx,
	type Layout,
	type Response,
} from "../../../framework";
import type { MessageId } from "../../../../lib/snowflake";
import { ROUTE_PREFIXES } from "../shared/kinds";
import { logger } from "../../../../observability/log";

const log = logger("trivia");
import {
	arrayOf,
	number,
	object,
	string,
	type Infer,
} from "../../../../db/stored-json";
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

const ANSWER_MS = 20_000;

/** The regional indicator for the `i`th letter: 🇦 🇧 🇨 … */
const letterEmoji = (i: number) => String.fromCodePoint(0x1f1e6 + i);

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

/** An answer: its text and its letter emoji. */
type Answer = { name: string; emoji: string };

/** A question being answered: its answers, and each member's pick with when they made it. */
type Round = {
	/** in its buttons' custom_ids, so a press finds it even before the message is known */
	id: string;
	question: Question;
	answers: Answer[];
	picks: Map<string, { answer: number; time: number }>;
};

/** The questions being answered in this process, by their id. */
export type TriviaRounds = { byId: Map<string, Round>; made: number };

export const createTriviaRounds = (): TriviaRounds => ({
	byId: new Map(),
	made: 0,
});

/** Discord's limit on a button's label. */
const MAX_LABEL = 80;
const label = (text: string) =>
	text.length > MAX_LABEL ? text.slice(0, MAX_LABEL - 1) + "…" : text;

/** The question's box: what it is about, the question, then its answers or how it went. */
function questionView(
	round: Round,
	end: { closesAt: number } | { winners: string[] },
): Layout {
	const { question, answers } = round;
	const about = `-# ${safe(question.category)} · ${safe(question.difficulty)} · from <https://opentdb.com/>`;
	const head = `### Trivia\n${about}\n**${safe(question.question)}**`;
	if ("closesAt" in end)
		return layout([
			container({}, [
				textBlock(
					raw(
						`${head}\nAnswers close <t:${Math.ceil(end.closesAt / 1000)}:R>.`,
					),
				),
				row(
					...answers.map((a, i) =>
						button({
							label: label(a.name),
							emoji: a.emoji,
							style: "secondary",
							customId: triviaAnswerId(round.id, i),
						}),
					),
				),
				textBlock(
					raw(
						"-# Press an answer. Only you see what you picked, and you can change it until the time is up.",
					),
				),
			]),
		]);
	const correct = answers.findIndex(
		(a) => a.name === question.correct_answer,
	);
	const counts = answers.map(
		(_, i) =>
			[...round.picks.values()].filter((p) => p.answer === i).length,
	);
	const list = answers
		.map(
			(a, i) =>
				`${i === correct ? "✅" : "▫️"} ${a.emoji} ${safe(a.name)} · ${counts[i]}`,
		)
		.join("\n");
	const who = end.winners.length
		? `🏆 ${humanList(
				end.winners.map((w) => `<@${w}>`),
				"and",
			)} got it right.`
		: "Nobody got it right.";
	return layout([
		container({}, [
			textBlock(raw(`${head}\n${list}\n${who}`)),
			textBlock(
				markup`-# For another question, use ${slashMention("play")}.`,
			),
		]),
	]);
}

/** An answer button's custom_id: the prefix, the question's id and the answer's index. */
const triviaAnswerId = (round: string, i: number) =>
	`${ROUTE_PREFIXES.triviaAnswer}|${round}|${i}`;

export async function trivia(
	ctx: Ctx,
	rounds: TriviaRounds,
): Promise<Response> {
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
		.map((name, i) => ({ name, emoji: letterEmoji(i) }));
	// the game is played in the channel after the answer
	const answer =
		ctx.surface === "text"
			? noAnswer
			: reply("✓", { visibility: "private" });
	return answerFirst(answer, () => play(ctx, rounds, { question, answers }));
}

/** Who picked the correct answer, fastest first. */
function winnersOf(round: Round): string[] {
	const correct = round.answers.findIndex(
		(a) => a.name === round.question.correct_answer,
	);
	return [...round.picks]
		.filter(([, p]) => p.answer === correct)
		.sort(([, a], [, b]) => a.time - b.time)
		.map(([id]) => id);
}

/** Posts the question, takes answers for 20 seconds and shows how it went. */
async function play(
	ctx: Ctx,
	rounds: TriviaRounds,
	asked: { question: Question; answers: Answer[] },
): Promise<void> {
	const channel = ctx.channelId;
	// unique in this process, and unlike the ids of questions asked before a restart
	const id = ctx.now().toString(36) + "-" + (rounds.made++).toString(36);
	const round: Round = { id, ...asked, picks: new Map() };
	gameStarted("trivia");
	const closesAt = ctx.now() + ANSWER_MS;
	// it takes answers before send returns: a press can come first
	rounds.byId.set(id, round);
	let message: { id: MessageId };
	try {
		message = await ctx.discord.send(
			channel,
			questionView(round, { closesAt }),
		);
	} catch (e) {
		rounds.byId.delete(id);
		throw e;
	}
	setTimeout(() => {
		rounds.byId.delete(id);
		const winners = winnersOf(round);
		gameEnded("trivia", winners.length ? "won" : "nobody");
		ctx.discord
			.edit(channel, message.id, questionView(round, { winners }))
			// the question may have been deleted
			.catch((e: unknown) =>
				log.warn("showing the answer failed", { err: e }),
			);
	}, ANSWER_MS);
}

/** A press of an answer: the member's pick, which they can change until the time is up. */
export const triviaAnswerRoute = (rounds: TriviaRounds) =>
	route({
		prefix: ROUTE_PREFIXES.triviaAnswer,
		parse: ([round, i]) => {
			const n = Number(i);
			return round !== undefined && Number.isInteger(n) && n >= 0
				? { round, answer: n }
				: undefined;
		},
		handle(ctx, { round: id, answer }) {
			const round = rounds.byId.get(id);
			const picked = round?.answers[answer];
			if (!round || !picked)
				return fail(
					markup`This question has closed. For another one, use ${slashMention("play")}.`,
				);
			const before = round.picks.get(ctx.user.id);
			round.picks.set(ctx.user.id, { answer, time: ctx.now() });
			const what = `${picked.emoji} ${safe(picked.name)}`;
			return reply(
				raw(
					before === undefined || before.answer === answer
						? `You picked ${what}. You can change it until the time is up.`
						: `You changed your pick to ${what}.`,
				),
				{ visibility: "private" },
			);
		},
	});
