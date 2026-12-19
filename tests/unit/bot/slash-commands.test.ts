// What the bot registers: Discord caps each type of command separately (100 slash, 15
// message and 15 user commands), and a context menu command's key keeps it apart from a
// command of another type with the same name.

import { describe, expect, it } from "vitest";
import {
	checkCommandCounts,
	commandKey,
} from "../../../src/bot/slash-commands";

const of = (type: number, n: number) =>
	Array.from({ length: n }, () => ({ type }));

describe("the registered commands", () => {
	it("allows up to each type's limit", () => {
		expect(() =>
			checkCommandCounts([...of(1, 100), ...of(3, 15), ...of(2, 15)]),
		).not.toThrow();
		// a slash command without a type is one
		expect(() =>
			checkCommandCounts(of(1, 99).map(() => ({}))),
		).not.toThrow();
	});

	it("refuses more of a type than Discord registers", () => {
		expect(() => checkCommandCounts(of(1, 101))).toThrow(
			"101 ChatInput commands: Discord registers at most 100",
		);
		expect(() => checkCommandCounts(of(3, 16))).toThrow(
			"16 Message commands: Discord registers at most 15",
		);
		expect(() => checkCommandCounts(of(2, 16))).toThrow(
			"16 User commands: Discord registers at most 15",
		);
	});

	it("keys a slash command by its name, a context menu command by its type too", () => {
		expect(commandKey({ name: "help" })).toBe("help");
		expect(commandKey({ type: 1, name: "help" })).toBe("help");
		expect(commandKey({ type: 3, name: "Give rank" })).toBe("3:Give rank");
		expect(commandKey({ type: 2, name: "Give rank" })).toBe("2:Give rank");
	});
});
