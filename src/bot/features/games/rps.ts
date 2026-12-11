// Rock paper scissors: whoever starts it is player 1, the first other member to press a
// button is player 2. Picks show only as Ready until both have picked; nobody can change
// theirs. It ignores the server's fun setting (as it always has).

import { button, element, reply, Text } from "../../framework";

type Choice = "rock" | "paper" | "scissors";
type Player = { id: string; choice: Choice | null };
export type RPSState = { p1: Player; p2: Player | null };

const CHOICES: Choice[] = ["rock", "paper", "scissors"];
/** what each choice beats, and how */
const BEATS: { [c in Choice]: [Choice, string, string] } = {
	rock: ["scissors", "smashes", " to bits. "],
	scissors: ["paper", "cut up", " into shreds. "],
	paper: ["rock", "covers", ". "],
};

/** the `<@!id>` mention form, which these messages have always used */
const at = (id: string) => `<@!${id}>`;

/** Text whose mentions of `pinged` ping. */
const text = (content: string, pinged: string[]) =>
	new Text(content, {
		users: [...new Set(pinged)],
		roles: [],
		everyone: false,
	});

const privately = (content: string) =>
	({
		response: reply(content, { visibility: "private" }),
	}) as const;

function render(state: RPSState) {
	const { p1, p2 } = state;
	if (p1.choice && p2?.choice) {
		if (p1.choice === p2.choice) {
			const plural = p1.choice.endsWith("s")
				? p1.choice
				: p1.choice + "s";
			return {
				text: text(
					`Tie. ${at(p1.id)} and ${at(p2.id)}'s ${plural} refuse to fight eachother. No one wins.`,
					[],
				),
				rows: [],
			};
		}
		const winner = BEATS[p1.choice][0] === p2.choice ? p1 : p2;
		const loser = winner === p1 ? p2 : p1;
		const [, verb, flavour] = BEATS[winner.choice!];
		return {
			text: text(
				`${at(winner.id)}'s ${winner.choice} ${verb} ${at(loser.id)}'s ${loser.choice}${flavour}${at(winner.id)} wins.`,
				[winner.id],
			),
			rows: [],
		};
	}
	const line = (name: "p1" | "p2") => {
		const p = state[name];
		if (!p) return `Player ${name}: *Press a button below to join*`;
		return `Player ${name}: ${at(p.id)}, ${p.choice == null ? "*Not Ready*" : "**Ready**"}`;
	};
	// players who haven't picked yet are pinged
	const waiting = [p1, p2].filter((p) => p && p.choice == null) as Player[];
	return {
		text: text(
			`**Rock Paper Scissors**\n${line("p1")}\n${line("p2")}\n`,
			waiting.map((p) => p.id),
		),
		rows: [
			CHOICES.map((c) =>
				button<Choice>({
					label: c,
					style: "secondary",
					disabled: false,
					on: c,
				}),
			),
		],
	};
}

export const rockPaperScissors = element<RPSState, Choice>({
	kind: "RPS",
	errorStyle: "fancy",
	encode: (c) => [c],
	decode: ([c]) => CHOICES.find((x) => x === c),
	render,
	update(state, choice, ctx) {
		const by = ctx.user.id;
		for (const p of [state.p1, state.p2])
			if (p?.id === by) {
				if (p.choice != null)
					return privately("You cannot change your selection.");
				p.choice = choice;
				return { state };
			}
		if (state.p2 != null)
			return privately("There are already two players in this game.");
		return { state: { ...state, p2: { id: by, choice } } };
	},
});

export const newRockPaperScissors = (author: string): RPSState => ({
	p1: { id: author, choice: null },
	p2: null,
});
