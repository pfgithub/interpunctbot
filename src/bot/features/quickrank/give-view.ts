// The Give a rank panel (give.ts): its state and messages, what it shows, and the form
// for the member's time.

import { humanList } from "../../../lib/text";
import {
	button,
	container,
	labelled,
	layout,
	MAX_ROW_BUTTONS,
	MAX_SELECT_OPTIONS,
	modal,
	raw,
	row,
	select,
	textBlock,
	textInput,
} from "../../framework";

import { roleMentions } from "./ranks";
import type {
	ChannelId,
	MessageId,
	RoleId,
	UserId,
} from "../../../lib/snowflake";

/** Discord allows 40 components in a message: 4 rows of 5 rank buttons, then a select. */
const MAX_BUTTONS = 4 * MAX_ROW_BUTTONS;
/** Past the buttons, a select per 25 ranks: 4 rows of them fit beside the time button. */
const MAX_SELECTS = 4;
const MAX_IN_SELECTS = MAX_SELECTS * MAX_SELECT_OPTIONS;

type Choice = {
	role: RoleId;
	label: string;
	emoji?: string;
	has: boolean;
};

/**
 * Who a rank is for, and where the channel is told: in `channel`, as a reply to the member's
 * `message` when the rank is for one (the menu on their message, Give a rank, reacting), else
 * on its own (/rank, a ticket's rank menu).
 */
export type Target = {
	channel: ChannelId;
	message?: MessageId;
	member: UserId;
};

export type State = Target & {
	snippet: string;
	ranks: Choice[];
	/** "SUB-10 also gives SUB-15 and SUB-20", one per rank that gives more */
	also: string[];
	timed: boolean;
	/** given: the roles, and the announcement unless Discord refused it */
	given?: Given;
	/** with `given`: Undo took them back (stageOf reads the two) */
	undone?: boolean;
};
export type Given = { roles: RoleId[]; announcement?: MessageId };

/** Where the panel is: picking a rank, given (with Undo), or taken back. */
export type Stage = { t: "picking" } | { t: "given" | "undone"; given: Given };
export const stageOf = (s: State): Stage =>
	s.given
		? { t: s.undone ? "undone" : "given", given: s.given }
		: { t: "picking" };

export type Msg =
	| { t: "give"; role: RoleId }
	/** part: which of the selects, for each needs its own custom_id */
	| { t: "pick"; part: number; values: RoleId[] }
	| { t: "time" }
	| { t: "undo" };

export const GIVE_TAG = { give: "g", pick: "p", time: "t", undo: "u" } as const;

export function renderGive(s: State) {
	const stage = stageOf(s);
	if (stage.t !== "picking") {
		const given = humanList(roleMentions(stage.given.roles), "and");
		return layout<Msg>([
			container<Msg>({}, [
				textBlock(
					raw(
						stage.t === "undone"
							? `Took ${given} back from <@${s.member}>.`
							: `Gave <@${s.member}> ${given}.\n-# ${stage.given.announcement ? (s.message === undefined ? "I posted it in the channel." : "I posted it under their message.") : "Discord didn't let me post it in that channel."}`,
					),
				),
			]),
			...(stage.t === "undone"
				? []
				: [
						row<Msg>(
							button({
								label: "Undo",
								emoji: "↩️",
								on: { t: "undo" },
							}),
						),
					]),
		]);
	}
	const buttons = s.ranks.length <= MAX_BUTTONS;
	const rows = [];
	if (buttons)
		for (let i = 0; i < s.ranks.length; i += 5)
			rows.push(
				row<Msg>(
					...s.ranks.slice(i, i + 5).map((r) =>
						button<Msg>({
							label: r.label,
							...(r.emoji ? { emoji: r.emoji } : {}),
							disabled: r.has,
							on: { t: "give", role: r.role },
						}),
					),
				),
			);
	else {
		const shown = s.ranks.slice(0, MAX_IN_SELECTS);
		const parts = Math.ceil(shown.length / MAX_SELECT_OPTIONS);
		for (let part = 0; part < parts; part++) {
			const from = part * MAX_SELECT_OPTIONS;
			const ranks = shown.slice(from, from + MAX_SELECT_OPTIONS);
			rows.push(
				row<Msg>(
					select<Msg>({
						placeholder:
							parts === 1
								? "Choose a rank"
								: `Choose a rank (${from + 1} to ${from + ranks.length})`,
						options: ranks.map((r) => ({
							label: r.label,
							value: r.role,
							...(r.emoji ? { emoji: r.emoji } : {}),
							...(r.has
								? { description: "They have it already" }
								: {}),
						})),
						on: { t: "pick", part, values: [] },
					}),
				),
			);
		}
	}
	const notes = [
		...(s.ranks.length > MAX_IN_SELECTS
			? [
					`Only the first ${MAX_IN_SELECTS} ranks fit here: give the others with \`rank\`.`,
				]
			: []),
		...s.also,
		...(s.ranks.some((r) => r.has)
			? ["Greyed out: they have it already."]
			: []),
	];
	return layout<Msg>([
		container<Msg>({}, [
			textBlock(
				raw(
					`Give <@${s.member}> a rank for their message:\n${s.snippet}${notes.length ? `\n-# ${notes.join(" · ")}` : ""}`,
				),
			),
			...rows,
		]),
		...(s.timed
			? [
					row<Msg>(
						button({
							label: "Type their time",
							emoji: "⏱️",
							on: { t: "time" },
						}),
					),
				]
			: []),
	]);
}

export function timeForm() {
	return modal<Msg>({
		title: "Their time",
		keepDraft: false,
		items: [
			labelled({
				label: "Time",
				description:
					"Like 9:41 or 12m 5s: gives the timed rank it's under.",
				key: "time",
				input: textInput({ placeholder: "9:41", maxLength: 20 }),
			}),
		],
		on: { t: "time" },
	});
}

/** The member who sent the message; undefined for the bot's own, or one who left. */
