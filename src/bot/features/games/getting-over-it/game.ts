// A text version of Getting Over It with Bennett Foddy, for one player: each arrow has
// random outcomes (goi.json), and the last five things that happened show on the board.

import { GAME_KINDS } from "../shared/kinds";
import fs from "node:fs";
import {
	element,
	emoji,
	fixedText,
	hasEmoji,
	joinText,
	mention,
	onlyFor,
	slashMention,
	userMarkdown,
	type Catalog,
} from "../../../framework";
import { appPath } from "../../../../paths";
import { nullProto, ownGet } from "../../../../lib/safekeys";
import {
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	buttonNameCodec,
	refuse,
	type Game,
} from "../shared/game";
import {
	declarativeBoard,
	type BoardButton,
	type DeclarativeBoard,
} from "../shared/declarative-board";
import { isRecord } from "../../../../lib/is-record";

export type GettingOverItState = {
	player: string;
	level: string;
	event_index: number;
	events: string[];
};

/**
 * What can happen on a move: a message, or one with a weight (`chance`, default 1) and a
 * level to go to.
 */
type Outcome = string | { msg: string; goto?: string; chance?: number };
type Outcomes = Outcome[];
type Level = { text: string; left?: Outcomes; up?: Outcomes; right?: Outcomes };
type GoiData = {
	emojis: { [name: string]: string };
	levels: { [name: string]: Level };
	start: string;
};

/** `v` as a map of strings; throws naming `where` if it isn't one. */
function stringMap(v: unknown, where: string): { [name: string]: string } {
	if (!isRecord(v)) throw new Error(`goi.json: ${where} is not an object`);
	const out = nullProto<{ [name: string]: string }>();
	for (const [k, x] of Object.entries(v)) {
		if (typeof x !== "string")
			throw new Error(`goi.json: ${where}.${k} is not a string`);
		out[k] = x;
	}
	return out;
}

function parseOutcome(v: unknown, where: string): Outcome {
	if (typeof v === "string") return v;
	if (!isRecord(v)) throw new Error(`goi.json: ${where} is not an outcome`);
	const { msg, goto, chance, ...rest } = v;
	const extra = Object.keys(rest);
	if (extra.length)
		throw new Error(
			`goi.json: ${where} has unknown keys ${extra.join(", ")}`,
		);
	if (typeof msg !== "string")
		throw new Error(`goi.json: ${where}.msg is not a string`);
	if (goto !== undefined && typeof goto !== "string")
		throw new Error(`goi.json: ${where}.goto is not a string`);
	if (chance !== undefined && (typeof chance !== "number" || !(chance > 0)))
		throw new Error(`goi.json: ${where}.chance is not a positive number`);
	return {
		msg,
		...(goto !== undefined && { goto }),
		...(chance !== undefined && { chance }),
	};
}

/** The game's data, checked: the emojis, every level's text and outcomes, and the start. */
export function parseGoiData(raw: unknown): GoiData {
	if (!isRecord(raw)) throw new Error("goi.json: not an object");
	const emojis = stringMap(raw.emojis, "emojis");
	if (!isRecord(raw.levels))
		throw new Error("goi.json: levels is not an object");
	const levels = nullProto<{ [name: string]: Level }>();
	for (const [name, v] of Object.entries(raw.levels)) {
		const where = `levels.${name}`;
		if (!isRecord(v) || typeof v.text !== "string")
			throw new Error(`goi.json: ${where}.text is not a string`);
		const level: Level = { text: v.text };
		for (const dir of ["left", "up", "right"] as const) {
			const list = v[dir];
			if (list === undefined) continue;
			if (!Array.isArray(list) || list.length === 0)
				throw new Error(
					`goi.json: ${where}.${dir} is not a list of outcomes`,
				);
			level[dir] = list.map((o, i) =>
				parseOutcome(o, `${where}.${dir}[${i}]`),
			);
		}
		levels[name] = level;
	}
	if (typeof raw.start !== "string" || !Object.hasOwn(levels, raw.start))
		throw new Error("goi.json: start is not a level");
	const data = { emojis, levels, start: raw.start };
	const missing = missingLevels(data);
	if (missing.length)
		throw new Error(
			"goi.json: outcomes go to levels it doesn't have: " +
				missing.join(", "),
		);
	return data;
}

/** The levels outcomes go to that don't exist, as "<level>.<arrow> → <goto>". */
function missingLevels(data: GoiData): string[] {
	const missing: string[] = [];
	for (const [name, level] of Object.entries(data.levels))
		for (const dir of ["left", "up", "right"] as const)
			for (const o of level[dir] ?? [])
				if (
					typeof o !== "string" &&
					o.goto &&
					!Object.hasOwn(data.levels, o.goto)
				)
					missing.push(`${name}.${dir} → ${o.goto}`);
	return missing;
}

// read and checked on first use
let loaded: GoiData | undefined;
const goiData = (): GoiData =>
	(loaded ??= parseGoiData(
		JSON.parse(
			fs.readFileSync(
				appPath("src/bot/features/games/getting-over-it/goi.json"),
				"utf-8",
			),
		),
	));

/** Picks an outcome by its chance (default 1) with `random` in [0, 1) and adds it to the state. */
function happen(
	state: GettingOverItState,
	outcomes: Outcomes,
	random: number,
): void {
	const weights = outcomes.map((o) =>
		typeof o === "string" ? 1 : (o.chance ?? 1),
	);
	let pick = random * weights.reduce((a, b) => a + b, 0);
	let index = weights.findIndex((w) => (pick -= w) < 0);
	if (index === -1) index = outcomes.length - 1;
	const outcome = outcomes[index]!; // goi.json has no empty list of outcomes
	const msg = typeof outcome === "string" ? outcome : outcome.msg;
	state.events.push(`${state.event_index++} - ${msg}`);
	if (state.events.length > SHOWN_EVENTS) state.events.shift();
	if (typeof outcome !== "string" && outcome.goto) state.level = outcome.goto;
}

/**
 * Levels a game stored by an older goi.json can be on, which it didn't have (two outcomes
 * went to them), and where those outcomes go now.
 */
const MOVED_LEVELS: ReadonlyMap<string, string> = new Map([
	["boxes", "boxesbottom"],
	["furnihouse", "slidehouse"],
]);

/** The level a stored game is on (every level goi.json's outcomes name exists: parseGoiData). */
function levelOf(levels: GoiData["levels"], name: string) {
	const level = ownGet(levels, MOVED_LEVELS.get(name) ?? name);
	if (!level)
		throw new Error(
			`goi: a game is on level ${name}, which goi.json doesn't have`,
		);
	return level;
}

/** How many of the last things that happened the board shows. */
const SHOWN_EVENTS = 5;

const DIRECTIONS = [
	["left", "←"],
	["up", "↑"],
	["right", "→"],
] as const;

/**
 * The game's story is goi.json's (its levels' scenes and what happens on a move, in
 * English): the scene and the events stored from it are shown as they are.
 */
function build(
	state: GettingOverItState,
	t: Catalog,
): DeclarativeBoard<GettingOverItState> {
	const g = t.games.gettingOverIt;
	const s = t.games.shared;
	const { levels, emojis } = goiData();
	const level = levelOf(levels, state.level);
	const scene = userMarkdown(
		level.text
			.replace(/{(.+?)}/g, (_, name: string) => {
				const v = name.trim();
				const key = v === "player" ? "normalcharacter" : v;
				// the bot's own emoji of that name, or one of goi.json's;
				// a name neither has is marked as an error in the scene
				if (hasEmoji(key)) return emoji(key);
				return ownGet(emojis, key) ?? "{err`" + v + "`}";
			})
			.trimEnd(),
	);
	return {
		content: joinText(
			[
				s.heading(g.title),
				scene,
				...state.events.map((e) => s.small(userMarkdown(e))),
				g.climbs(mention({ user: state.player, ping: false })),
			],
			"\n",
		),
		rows: [
			DIRECTIONS.map(([dir, label]): BoardButton<GettingOverItState> => ({
				label: fixedText(label),
				style: "secondary",
				disabled: level[dir] === undefined,
				name: "GO_" + dir,
				press(ctx) {
					const pg = ctx.t.games.gettingOverIt;
					if (ctx.user.id !== state.player)
						return refuse(
							onlyFor(
								ctx.t,
								state.player,
								pg.onlyPlayer,
								pg.yourOwn(slashMention("play")),
							),
						);
					const outcomes = level[dir];
					// the arrow is enabled only when the level has outcomes that way
					if (!outcomes) return {};
					happen(state, outcomes, ctx.random());
					return { state };
				},
			})),
		],
	};
}

export const gettingOverIt: Game<GettingOverItState> = element({
	kind: GAME_KINDS.goi,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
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
