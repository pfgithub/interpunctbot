// "Don't ask me again" (plans/ux-style.md D6): the questions a member told the bot to skip
// on a server, for 30 days each, in the `dont_ask` table. /preferences lists them.

import { globalKnex } from "../../../db/knex";

/**
 * The questions a member can skip, in the order /preferences lists them: what it's about,
 * and what the bot does when it doesn't ask.
 */
export const QUESTIONS = {
	ticket_close: {
		name: "Closing a ticket",
		asks: "I ask before closing a ticket with its Close button.",
		skips: "I close a ticket as soon as you press its Close button",
	},
} as const;

export type Question = keyof typeof QUESTIONS;

export const ORDER = Object.keys(QUESTIONS) as Question[];

export function isQuestion(q: string | undefined): q is Question {
	return q !== undefined && Object.hasOwn(QUESTIONS, q);
}

/** How long "Don't ask me again" lasts (D6). */
export const SKIP_FOR_MS = 30 * 24 * 60 * 60 * 1000;

type Row = {
	guild_id: string;
	user_id: string;
	question: string;
	until: string | number;
};

function table() {
	if (!globalKnex) throw new Error("no database configured");
	return globalKnex<Row>("dont_ask");
}

/** The questions the member skips now, with when each is asked again (ms). */
export async function skipped(
	guildId: string,
	userId: string,
	now: number,
): Promise<Map<Question, number>> {
	const where = { guild_id: guildId, user_id: userId };
	await table().where(where).where("until", "<=", now).del();
	const rows = await table().where(where).select("question", "until");
	const out = new Map<Question, number>();
	for (const r of rows)
		if (isQuestion(r.question)) out.set(r.question, Number(r.until));
	return out;
}

/** Whether the member skips the question now. */
export async function skips(
	guildId: string,
	userId: string,
	question: Question,
	now: number,
): Promise<boolean> {
	const [row] = await table()
		.where({ guild_id: guildId, user_id: userId, question })
		.where("until", ">", now)
		.select("until");
	return row !== undefined;
}

/** Skips the question for SKIP_FOR_MS from now; returns when it's asked again. */
export async function skip(
	guildId: string,
	userId: string,
	question: Question,
	now: number,
): Promise<number> {
	const until = now + SKIP_FOR_MS;
	await table()
		.insert({ guild_id: guildId, user_id: userId, question, until })
		.onConflict(["guild_id", "user_id", "question"])
		.merge(["until"]);
	return until;
}

/** Asks the question again from now on. */
export async function askAgain(
	guildId: string,
	userId: string,
	question: Question,
): Promise<void> {
	await table().where({ guild_id: guildId, user_id: userId, question }).del();
}
