// A calculator with buttons: + - × ÷ and powers.

import {
	literal,
	object,
	oneOf,
	string,
	type Infer,
} from "../../../../db/stored-json";
import { GAME_KINDS } from "../shared/kinds";
import {
	element,
	fixedText,
	onlyFor,
	slashMention,
	type Plain,
} from "../../../framework";
import {
	GAME_USAGE_KEY,
	GAME_OPENED_BY,
	buttonNameCodec,
	gameMessage,
	refuse,
	unsupported,
	type GameUpdate,
} from "../shared/game";
import { gameButton } from "../shared/buttons";
import { buttonName, valueOf } from "../shared/button-names";
import { drawn } from "../shared/text";

/** A digit's or the point's button: "I,<what it types>". */
const INPUT = "I";
/** An operator's button: "O,<operator>". */
const OPERATOR = "O";

const OPS = ["+", "-", "×", "÷", "^"] as const;
type Op = (typeof OPS)[number];
const OP = oneOf(...OPS.map((o) => literal(o)));
const isOp = (s: string): s is Op => OPS.some((o) => o === s);

/**
 * As stored (the elements table). `previous` and `before_eq` are independent: after =
 * and then an operator, both are there.
 */
const STATE = object(
	{
		/** the number being typed */
		current: string,
	},
	{
		/** who may press its buttons; calculators posted before there was a check have none */
		player: string,
		/** the number and operation before it */
		previous: object({ operation: OP, number: string }),
		/** the last calculation, shown after = and repeated by pressing = again */
		before_eq: object({ operation: OP, lhs: string, number: string }),
	},
);
export type CalculatorState = Infer<typeof STATE>;

function apply(lhs: string, op: Op, rhs: string): number {
	const [a, b] = [+lhs, +rhs];
	switch (op) {
		case "+":
			return a + b;
		case "-":
			return a - b;
		case "×":
			return a * b;
		case "÷":
			return a / b;
		case "^":
			return a ** b;
	}
}

/** The calculation = would do: the one typed, or the last one again; undefined: none. */
function pending(
	state: CalculatorState,
): { lhs: string; op: Op; rhs: string } | undefined {
	const lhs = state.previous?.number ?? state.current;
	const rhs = state.previous ? state.current : state.before_eq?.number;
	const op = state.previous
		? state.previous.operation
		: state.before_eq?.operation;
	if (rhs == null || op == null) return undefined;
	return { lhs, op, rhs };
}

/** Does the pending calculation into `state`; false if there is nothing to calculate. */
function calculate(state: CalculatorState): boolean {
	const p = pending(state);
	if (!p) return false;
	const { lhs, op, rhs } = p;
	state.before_eq = { operation: op, lhs, number: rhs };
	state.previous = undefined;
	state.current = "" + apply(lhs, op, rhs);
	return true;
}

const SUPERSCRIPT = [..."⁰¹²³⁴⁵⁶⁷⁸⁹"];

function display(state: CalculatorState): string {
	const current = state.current || "0";
	let shown =
		(state.previous
			? state.previous.number + " " + state.previous.operation + " "
			: "") + current;
	if (state.previous?.operation === "^" && /^[0-9.]+$/.test(state.current))
		shown =
			state.previous.number +
			[...current]
				.map((c) => (c === "." ? "·" : SUPERSCRIPT[+c]))
				.join("");
	if (state.before_eq) {
		shown = "= " + shown;
		if (!state.previous)
			shown =
				state.before_eq.operation +
				" " +
				state.before_eq.number +
				" " +
				shown;
	}
	return shown;
}

export const calculator = element<CalculatorState, string>({
	kind: GAME_KINDS.calculator,
	usageKey: GAME_USAGE_KEY,
	openedBy: GAME_OPENED_BY,
	...buttonNameCodec,
	// the framework reads every stored state through it
	state: STATE,
	// only its player presses it: in their language
	render(state, ctx) {
		const c = ctx.t.games.calculator;
		// an operator needs a number before it
		const operatorsOff = !state.current;
		const canEq = pending(state) !== undefined;
		const op = (o: Op, label: Plain = fixedText(o)) =>
			gameButton(buttonName(OPERATOR, o), label, "secondary", {
				disabled: operatorsOff,
			});
		const digit = (n: string) =>
			gameButton(buttonName(INPUT, n), fixedText(n), "secondary");
		// the display: numbers and operators, in a code block
		return gameMessage(drawn("```\n" + display(state) + "\n```"), [
			[
				op("^", c.power),
				gameButton("negative", fixedText("±"), "secondary"),
				gameButton("bksp", fixedText("⌫"), "secondary"),
				gameButton("ac", c.allClear, "deny"),
			],
			[digit("7"), digit("8"), digit("9"), op("÷")],
			[digit("4"), digit("5"), digit("6"), op("×")],
			[digit("1"), digit("2"), digit("3"), op("-")],
			[
				digit("0"),
				gameButton(
					buttonName(INPUT, "."),
					fixedText("."),
					"secondary",
					{
						disabled: state.current.includes("."),
					},
				),
				gameButton(
					"eq",
					fixedText("="),
					canEq ? "primary" : "secondary",
					{
						disabled: !canEq,
					},
				),
				op("+"),
			],
		]);
	},
	update(stored, name, ctx): GameUpdate<CalculatorState> {
		// changed field by field below, and returned as the new state
		const state = { ...stored };
		const c = ctx.t.games.calculator;
		if (state.player !== undefined && ctx.user.id !== state.player)
			return refuse(
				onlyFor(
					ctx.t,
					state.player,
					c.onlyPlayer,
					c.yourOwn(slashMention("play")),
				),
			);
		const input = valueOf(name, INPUT);
		if (input !== undefined) {
			state.current += input;
			return { state };
		}
		const operator = valueOf(name, OPERATOR);
		if (operator !== undefined && isOp(operator)) {
			// an operator after a calculation typed in does it first (12 + 3 + → 15 +)
			if (state.previous) calculate(state);
			state.previous = { operation: operator, number: state.current };
			state.current = "";
			return { state };
		}
		switch (name) {
			case "ac":
				return { state: { player: state.player, current: "" } };
			case "bksp":
				if (state.current) state.current = state.current.slice(0, -1);
				else if (state.previous) {
					state.current = state.previous.number;
					state.previous = undefined;
				} else if (state.before_eq) {
					state.current = state.before_eq.number;
					state.previous = {
						number: state.before_eq.lhs,
						operation: state.before_eq.operation,
					};
					state.before_eq = undefined;
				}
				return { state };
			case "eq":
				if (!calculate(state)) return refuse(c.nothingToCalculate);
				return { state };
			case "negative":
				state.current = state.current.includes("-")
					? state.current.replace("-", "")
					: "-" + state.current;
				return { state };
		}
		return unsupported(ctx.t);
	},
});

export const createCalculator = (player: string): CalculatorState => ({
	player,
	current: "",
});
