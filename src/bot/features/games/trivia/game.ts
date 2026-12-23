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
	fail,
	fixedText,
	funOn,
	joinText,
	layout,
	mention,
	noAnswer,
	reply,
	route,
	row,
	slashMention,
	textBlock,
	userPlain,
	type Catalog,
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
import { gameEnded, gameStarted } from "../../../../observability/bot-metrics";
import { escapedNoPings as safe, mentionList } from "../shared/text";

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

/**
 * The question's box: what it is about, the question, then its answers or how it went.
 * Posted for everyone: `t` is the server's. The question and its answers are opentdb.com's
 * (in English).
 */
function questionView(
	t: Catalog,
	round: Round,
	end: { closesAt: number } | { winners: string[] },
): Layout {
	const tr = t.games.trivia;
	const { question, answers } = round;
	const head = tr.head(
		tr.source(safe(question.category), safe(question.difficulty)),
		safe(question.question),
	);
	if ("closesAt" in end)
		return layout([
			container({}, [
				textBlock(tr.closes(head, Math.ceil(end.closesAt / 1000))),
				row(
					...answers.map((a, i) =>
						button({
							label: userPlain(label(a.name)),
							emoji: a.emoji,
							style: "secondary",
							customId: triviaAnswerId(round.id, i),
						}),
					),
				),
				textBlock(tr.howToAnswer),
			]),
		]);
	const correct = answers.findIndex(
		(a) => a.name === question.correct_answer,
	);
	const counts = answers.map(
		(_, i) =>
			[...round.picks.values()].filter((p) => p.answer === i).length,
	);
	const list = answers.map((a, i) =>
		tr.answer(i === correct, a.emoji, safe(a.name), counts[i]!),
	);
	const who = end.winners.length
		? tr.winners(
				mentionList(
					t,
					end.winners.map((w) => mention({ user: w, ping: false })),
				),
			)
		: tr.nobody;
	return layout([
		container({}, [
			textBlock(joinText([head, ...list, who], "\n")),
			row(
				button({
					label: tr.another,
					style: "primary",
					customId: ROUTE_PREFIXES.triviaAgain,
				}),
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
	// a slash command shows "thinking…" while it waits
	if (ctx.surface !== "slash") await ctx.discord.typing(ctx.channelId);
	const question = await fetchQuestion();
	if (!question) return fail(ctx.t.games.trivia.noQuestion);
	const answers = [question.correct_answer, ...question.incorrect_answers]
		.sort()
		.map((name, i) => ({ name, emoji: letterEmoji(i) }));
	const asked = { question, answers };
	if (ctx.surface === "slash") {
		// the question is the answer (Discord shows who used /play), edited through the
		// command's token when the time is up
		const edit = ctx.editLater;
		if (!edit) throw new Error("trivia: a slash command without its token");
		const { round, closesAt } = openRound(ctx, rounds, asked, edit);
		return reply(questionView(ctx.guildT, round, { closesAt }));
	}
	// the game is played in the channel after the answer
	const answer =
		ctx.surface === "text"
			? noAnswer
			: reply(fixedText("✓"), { visibility: "private" });
	return answerFirst(answer, () => play(ctx, rounds, asked));
}

/**
 * A new question taking answers, closed after ANSWER_MS: its message (`edit` edits it)
 * then shows how it went.
 */
function openRound(
	ctx: Ctx,
	rounds: TriviaRounds,
	asked: { question: Question; answers: Answer[] },
	edit: (view: Layout) => Promise<void>,
): { round: Round; closesAt: number } {
	// unique in this process, and unlike the ids of questions asked before a restart
	const id = ctx.now().toString(36) + "-" + (rounds.made++).toString(36);
	const round: Round = { id, ...asked, picks: new Map() };
	gameStarted("trivia");
	const closesAt = ctx.now() + ANSWER_MS;
	// it takes answers before its message is out: a press can come first
	rounds.byId.set(id, round);
	setTimeout(() => {
		// gone already: its message couldn't be sent
		if (!rounds.byId.delete(id)) return;
		const winners = winnersOf(round);
		gameEnded("trivia", winners.length ? "won" : "nobody");
		edit(questionView(ctx.guildT, round, { winners }))
			// the question may have been deleted
			.catch((e: unknown) =>
				log.warn("showing the answer failed", { err: e }),
			);
	}, ANSWER_MS);
	return { round, closesAt };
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
	let message: { id: MessageId } | undefined;
	const { round, closesAt } = openRound(ctx, rounds, asked, async (view) => {
		// not sent: nothing to show it on
		if (message) await ctx.discord.edit(channel, message.id, view);
	});
	try {
		message = await ctx.discord.send(
			channel,
			questionView(ctx.guildT, round, { closesAt }),
		);
	} catch (e) {
		rounds.byId.delete(round.id);
		throw e;
	}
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
			const tr = ctx.t.games.trivia;
			if (!round || !picked) return fail(tr.closed(slashMention("play")));
			const before = round.picks.get(ctx.user.id);
			round.picks.set(ctx.user.id, { answer, time: ctx.now() });
			const what = tr.pick(picked.emoji, safe(picked.name));
			return reply(
				before === undefined || before.answer === answer
					? tr.picked(what)
					: tr.changed(what),
				{ visibility: "private" },
			);
		},
	});

/**
 * Another question, under a question's result: a new question in the channel, as
 * `/play game:trivia` asks one. Fun commands and games turned off turn it off too.
 */
export const triviaAgainRoute = (rounds: TriviaRounds) =>
	route({
		prefix: ROUTE_PREFIXES.triviaAgain,
		parse: () => ({}),
		requires: funOn,
		handle: async (ctx) => await trivia(ctx, rounds),
	});
