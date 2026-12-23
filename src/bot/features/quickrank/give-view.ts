// The Give a rank panel (give.ts): its state and messages, what it shows, and the form
// for the member's time.

import {
	button,
	type Catalog,
	type Ctx,
	fixedText,
	mention,
	container,
	labelled,
	layout,
	MAX_ROW_BUTTONS,
	MAX_SELECT_OPTIONS,
	modal,
	row,
	select,
	slashMention,
	textBlock,
	textInput,
	treeText,
	type Text,
	type TextNode,
	userMarkdown,
	userPlain,
} from "../../framework";

import { roleList } from "./ranks";
import { notGivenText, type NotGiven } from "./grant";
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

/**
 * Text worked out when the panel was opened, as stored in its state: its tree, or its
 * markdown in a panel opened before they were stored as trees.
 */
type Stored = TextNode | string;

const stored = (s: Stored): Text =>
	typeof s === "string" ? userMarkdown(s) : treeText(s);

export type State = Target & {
	/** the member's message, quoted (in the words of whoever opened the panel) */
	snippet: Stored;
	ranks: Choice[];
	/** "SUB-10 also gives SUB-15 and SUB-20", one per rank that gives more (with the role names as they are) */
	also: Stored[];
	timed: boolean;
	/** given: the roles, and the announcement unless Discord refused it */
	given?: Given;
	/** with `given`: Undo took them back (stageOf reads the two) */
	undone?: boolean;
};
export type Given = {
	roles: RoleId[];
	announcement?: MessageId;
	/** the rank's roles Discord didn't give (`roles` are the ones it did) */
	failed?: NotGiven[];
};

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

export function renderGive(s: State, ctx: Pick<Ctx, "t">) {
	const t = ctx.t.quickrank.give;
	const member = mention({ user: s.member, ping: false });
	const stage = stageOf(s);
	if (stage.t !== "picking") {
		const given = roleList(ctx.t, stage.given.roles);
		const notGiven =
			stage.t === "given"
				? notGivenText(ctx.t, stage.given.failed ?? [])
				: undefined;
		return layout<Msg>([
			container<Msg>({}, [
				textBlock(
					stage.t === "undone"
						? t.tookBack(given, member)
						: t.gave(
								member,
								given,
								stage.given.announcement
									? s.message === undefined
										? t.postedInChannel
										: t.postedUnderMessage
									: t.couldNotPost,
							),
				),
				...(notGiven ? [textBlock(notGiven)] : []),
			]),
			...(stage.t === "undone"
				? []
				: [
						row<Msg>(
							button({
								label: t.undo,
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
							label: userPlain(r.label),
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
								? t.chooseRank
								: t.chooseRankFrom(
										from + 1,
										from + ranks.length,
									),
						options: ranks.map((r) => ({
							label: userPlain(r.label),
							value: r.role,
							...(r.emoji ? { emoji: r.emoji } : {}),
							...(r.has ? { description: t.hasIt } : {}),
						})),
						on: { t: "pick", part, values: [] },
					}),
				),
			);
		}
	}
	const notes = [
		...(s.ranks.length > MAX_IN_SELECTS
			? [t.onlyFirst(MAX_IN_SELECTS, slashMention("rank"))]
			: []),
		...s.also.map(stored),
		// the menus say it in each option instead
		...(buttons && s.ranks.some((r) => r.has) ? [t.greyedOut] : []),
	];
	return layout<Msg>([
		container<Msg>({}, [
			textBlock(
				s.message === undefined
					? t.pickMember(member, notes)
					: t.pick(member, stored(s.snippet), notes),
			),
			...rows,
		]),
		...(s.timed
			? [
					row<Msg>(
						button({
							label: t.typeTime,
							emoji: "⏱️",
							on: { t: "time" },
						}),
					),
				]
			: []),
	]);
}

export function timeForm(t: Catalog) {
	const form = t.quickrank.give.timeForm;
	return modal<Msg>({
		title: form.title,
		items: [
			labelled({
				label: form.label,
				description: form.description,
				key: "time",
				input: textInput({
					placeholder: fixedText("9:41"),
					maxLength: 20,
				}),
			}),
		],
		on: { t: "time" },
	});
}

/** The member who sent the message; undefined for the bot's own, or one who left. */
