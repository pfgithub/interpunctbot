// Sample: rock paper scissors in the new style (plans/ux-style.md, "Interactive
// elements"). A components v2 board: who plays and whether they have picked, in words;
// labelled buttons; a press that can't count answers only the presser and says what to
// do instead; the finished game keeps the result and loses its buttons.

import {
	button,
	container,
	element,
	layout,
	md,
	mention,
	raw,
	reply,
	row,
	slashMention,
	textBlock,
	type Command,
	type Ctx,
	type Text,
} from "../../framework";

type Choice = "rock" | "paper" | "scissors";
type Player = { id: string; choice: Choice | null };
type State = { p1: Player; p2: Player | null };

const CHOICES: {
	[c in Choice]: { label: string; emoji: string; beats: Choice };
} = {
	rock: { label: "Rock", emoji: "🪨", beats: "scissors" },
	paper: { label: "Paper", emoji: "📄", beats: "rock" },
	scissors: { label: "Scissors", emoji: "✂️", beats: "paper" },
};
const NAMES = Object.keys(CHOICES) as Choice[];

const who = (id: string) => mention({ user: id, ping: false });

function status(p: Player | null, n: number): Text {
	if (!p) return raw(`Player ${n}: nobody yet. Pick to join.`);
	return md`Player ${String(n)}: ${who(p.id)}, ${p.choice ? "has picked" : "has not picked yet"}`;
}

function render(state: State) {
	const { p1, p2 } = state;
	const title = textBlock(raw("**Rock paper scissors**"));
	if (p1.choice && p2?.choice) {
		const picks = md`${who(p1.id)} picked ${p1.choice}. ${who(p2.id)} picked ${p2.choice}.`;
		const result =
			p1.choice === p2.choice
				? raw("It's a tie.")
				: CHOICES[p1.choice].beats === p2.choice
					? md`${who(p1.id)} wins: ${p1.choice} beats ${p2.choice}.`
					: md`${who(p2.id)} wins: ${p2.choice} beats ${p1.choice}.`;
		return layout<Choice>([
			container({}, [title, textBlock(result), textBlock(picks)]),
		]);
	}
	return layout<Choice>([
		container({}, [
			title,
			textBlock(md`${status(p1, 1)}\n${status(p2, 2)}`),
			textBlock(
				raw("-# Picks stay hidden until both players have picked."),
			),
			row(
				...NAMES.map((c) =>
					button<Choice>({
						label: CHOICES[c].label,
						emoji: CHOICES[c].emoji,
						style: "secondary",
						on: c,
					}),
				),
			),
		]),
	]);
}

const privately = (text: Text) => ({
	response: reply(text, { visibility: "private" }),
});

export const rpsSample = element<State, Choice>({
	kind: "UXRPS",
	encode: (c) => [c],
	decode: ([c]) => NAMES.find((x) => x === c),
	render,
	update(state, choice, ctx: Ctx) {
		const by = ctx.user.id;
		for (const p of [state.p1, state.p2])
			if (p?.id === by) {
				if (p.choice != null)
					return privately(
						md`You already picked ${p.choice}. Picks can't be changed.`,
					);
				p.choice = choice;
				return { state };
			}
		if (state.p2 != null)
			return privately(
				md`This game already has two players. To start your own, use ${slashMention("play rock_paper_scissors")}.`,
			);
		return { state: { ...state, p2: { id: by, choice } } };
	},
});

/** `/play rock_paper_scissors` posting the sample's board; its name and docs stay. */
export function rpsCommandSample(original: Command): Command {
	return {
		...original,
		run: (ctx) =>
			rpsSample.create(ctx, {
				p1: { id: ctx.user.id, choice: null },
				p2: null,
			}),
	};
}
