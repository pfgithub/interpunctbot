// A text version of Getting Over It with Bennett Foddy, for one player: each arrow has
// random outcomes (goi.json), and the last five things that happened show on the board.

import { GAME_KINDS } from "../shared/kinds";
import fs from "node:fs";
import { element, emoji, hasEmoji } from "../../../framework";
import { appPath } from "../../../../paths";
import { ownGet } from "../../../../lib/safekeys";
import {
	GAME_USAGE_KEY,
	buttonNameCodec,
	refuse,
	type Game,
} from "../shared/game";
import {
	declarativeBoard,
	type BoardButton,
	type DeclarativeBoard,
} from "../shared/declarative-board";

export type GettingOverItState = {
	player: string;
	level: string;
	event_index: number;
	events: string[];
};

/** What can happen on a move: a message, or one with a chance and a level to go to. */
type Outcomes = (string | { msg: string; goto?: string; chance?: string })[];
type Level = { text: string; left?: Outcomes; up?: Outcomes; right?: Outcomes };
type GoiData = {
	emojis: { [name: string]: string };
	levels: { [name: string]: Level };
	start: string;
};

// read on first use, not on import
let data: GoiData | undefined;
function goiData(): GoiData {
	data ??= JSON.parse(
		fs.readFileSync(appPath("src/bot/features/games/goi.json"), "utf-8"),
	) as GoiData;
	return data;
}

/** Picks an outcome by its chance (default 1) with `random` in [0, 1) and adds it to the state. */
function happen(
	state: GettingOverItState,
	outcomes: Outcomes,
	random: number,
): void {
	const weights = outcomes.map((o) =>
		typeof o === "string" || o.chance === undefined ? 1 : +o.chance,
	);
	let pick = random * weights.reduce((a, b) => a + b, 0);
	let index = weights.findIndex((w) => (pick -= w) < 0);
	if (index === -1) index = outcomes.length - 1;
	const outcome = outcomes[index]!; // goi.json has no empty list of outcomes
	const msg = typeof outcome === "string" ? outcome : outcome.msg;
	state.events.push(`${state.event_index++} - ${msg}`);
	if (state.events.length > 5) state.events.shift();
	if (typeof outcome !== "string" && outcome.goto) state.level = outcome.goto;
}

const DIRECTIONS = [
	["left", "←"],
	["up", "↑"],
	["right", "→"],
] as const;

function build(
	state: GettingOverItState,
): DeclarativeBoard<GettingOverItState> {
	const { levels, emojis } = goiData();
	const level = ownGet(levels, state.level);
	const scene = level
		? level.text.replace(/{(.+?)}/g, (_, name: string) => {
				const v = name.trim();
				const key = v === "player" ? "normalcharacter" : v;
				// the bot's own emoji of that name, or one of goi.json's
				if (hasEmoji(key)) return emoji(key);
				return ownGet(emojis, key) ?? "{err`" + v + "`}";
			})
		: `Level \`${state.level}\` doesn't exist.`;
	return {
		content:
			"**Getting Over It with Bennett Foddy**\n" +
			scene +
			state.events.map((e) => `\n${e}`).join(""),
		rows: [
			DIRECTIONS.map(([dir, label]): BoardButton<GettingOverItState> => ({
				label,
				style: "secondary",
				disabled: level?.[dir] === undefined,
				name: "GO_" + dir,
				press(ctx) {
					if (ctx.user.id !== state.player)
						return refuse(
							"Only the player who started this game can press its buttons.",
						);
					const outcomes = level?.[dir];
					if (!outcomes) return refuse("This level doesn't exist.");
					happen(state, outcomes, ctx.random());
					return { state };
				},
			})),
		],
	};
}

export const gettingOverIt: Game<GettingOverItState> = element<
	GettingOverItState,
	string
>({
	kind: GAME_KINDS.goi,
	usageKey: GAME_USAGE_KEY,
	...buttonNameCodec,
	...declarativeBoard(build),
});

// games stored before this also have a start_time, which nothing reads
export const createGettingOverIt = (author: string): GettingOverItState => ({
	player: author,
	level: goiData().start,
	event_index: 1,
	events: [],
});
