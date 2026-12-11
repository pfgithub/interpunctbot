import { SampleMessage, button, componentRow } from "../../../lib/buttons";
import {
	CreateOpts,
	Game,
	GameInit,
	HandleInteractionResponse,
} from "../../../lib/gameTypes";

type CalcOp = "+" | "-" | "×" | "÷" | "^";
type CalcState = {
	current: string;
	previous?: {
		operation: CalcOp;
		number: string;
	};
	before_eq?: {
		operation: CalcOp;
		lhs: string;
		number: string;
	};
};

const Calculator: Game<CalcState> & GameInit<CalcState, [CreateOpts]> = {
	kind: "CALC",
	init({ author_id }) {
		return { current: "" };
	},
	render(state, key, info): SampleMessage {
		const currentText = state.current || "0";
		let renderedCalculator =
			(state.previous
				? state.previous.number + " " + state.previous.operation + " "
				: "") + currentText;
		if (
			state.previous &&
			state.previous.operation === "^" &&
			state.current.match(/^[0-9.]+$/)
		) {
			renderedCalculator =
				state.previous.number +
				[...currentText]
					.map((c) => (c === "." ? "·" : [..."⁰¹²³⁴⁵⁶⁷⁸⁹"][+c]))
					.join("");
		}
		if (state.before_eq) {
			renderedCalculator = "= " + renderedCalculator;
			if (!state.previous) {
				renderedCalculator =
					state.before_eq.operation +
					" " +
					state.before_eq.number +
					" " +
					renderedCalculator;
			}
		}
		const operations_enabled = !!state.current;
		const eq_enabled = calculate(JSON.parse(JSON.stringify(state)));
		return {
			content: "```\n" + renderedCalculator + "\n```",
			embeds: [],
			components: [
				componentRow([
					button(key("O,^"), "xʸ", "secondary", {
						disabled: !operations_enabled,
					}),
					button(key("negative"), "±", "secondary", {}),
					button(key("bksp"), "⌫", "secondary", {}),
					button(key("ac"), "AC", "deny", {}),
				]),
				componentRow([
					button(key("I,7"), "7", "secondary", {}),
					button(key("I,8"), "8", "secondary", {}),
					button(key("I,9"), "9", "secondary", {}),
					button(key("O,÷"), "÷", "secondary", {
						disabled: !operations_enabled,
					}),
				]),
				componentRow([
					button(key("I,4"), "4", "secondary", {}),
					button(key("I,5"), "5", "secondary", {}),
					button(key("I,6"), "6", "secondary", {}),
					button(key("O,×"), "×", "secondary", {
						disabled: !operations_enabled,
					}),
				]),
				componentRow([
					button(key("I,1"), "1", "secondary", {}),
					button(key("I,2"), "2", "secondary", {}),
					button(key("I,3"), "3", "secondary", {}),
					button(key("O,-"), "-", "secondary", {
						disabled: !operations_enabled,
					}),
				]),
				componentRow([
					button(key("I,0"), "0", "secondary", {}),
					button(key("I,."), ".", "secondary", {
						disabled: state.current.includes("."),
					}),
					button(
						key("eq"),
						"=",
						eq_enabled ? "primary" : "secondary",
						{ disabled: !eq_enabled },
					),
					button(key("O,+"), "+", "secondary", {
						disabled: !operations_enabled,
					}),
				]),
			],
			allowed_mentions: { parse: [] },
		};
	},
	handleInteraction({
		state,
		author_id,
		key_name,
	}): HandleInteractionResponse<CalcState> {
		if (key_name.startsWith("I,")) {
			const insert = key_name.replace("I,", "");
			state.current += insert;
			return { kind: "update_state", state: state };
		} else if (key_name.startsWith("O,")) {
			const op = key_name.replace("O,", "");
			if (state.previous) {
				if (!calculate(state)) return { kind: "error", msg: "Never." };
			}
			state.previous = {
				operation: op as any,
				number: state.current,
			};
			state.current = "";
			return { kind: "update_state", state: state };
		} else if (key_name === "ac") {
			state.before_eq = undefined;
			state.previous = undefined;
			state.current = "";
			return { kind: "update_state", state: state };
		} else if (key_name === "bksp") {
			if (!state.current) {
				if (state.previous) {
					state.current = state.previous.number;
					state.previous = undefined;
				} else {
					if (state.before_eq) {
						state.current = state.before_eq.number;
						state.previous = {
							number: state.before_eq.lhs,
							operation: state.before_eq.operation,
						};
						state.before_eq = undefined;
					}
				}
			} else {
				state.current = state.current.substr(
					0,
					state.current.length - 1,
				);
			}
			return { kind: "update_state", state: state };
		} else if (key_name === "eq") {
			if (!calculate(state))
				return { kind: "error", msg: "Cannot = nothing" };

			// state.before_eq = {
			//     operation: prev.operation,
			//     lhs: state.current,
			//     number: prev.number,
			// };

			return { kind: "update_state", state: state };
		} else if (key_name === "negative") {
			if (state.current.includes("-")) {
				state.current = state.current.replace("-", "");
			} else {
				state.current = "-" + state.current;
			}
			return { kind: "update_state", state: state };
		} else return { kind: "error", msg: "TODO support " + key_name };
	},
};

function calculateValue(lhs_str: string, op: CalcOp, rhs_str: string): number {
	const lhs = +lhs_str;
	const rhs = +rhs_str;

	if (op === "+") {
		return lhs + rhs;
	} else if (op === "-") {
		return lhs - rhs;
	} else if (op === "×") {
		return lhs * rhs;
	} else if (op === "÷") {
		return lhs / rhs;
	} else if (op === "^") {
		return lhs ** rhs;
	} else {
		throw new Error("bad calculation");
	}
}
function calculate(state: CalcState): boolean {
	const lhs = state.previous?.number ?? state.current;
	const rhs = state.previous ? state.current : state.before_eq?.number;
	const op = state.previous
		? state.previous.operation
		: state.before_eq?.operation;
	if (rhs == null || op == null) return false;

	state.before_eq = {
		operation: op,
		lhs,
		number: rhs,
	};
	state.previous = undefined;
	state.current = "" + calculateValue(lhs, op, rhs);

	return true;
}

export { Calculator };
