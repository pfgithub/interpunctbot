// src/bot/site/example-check.ts: the website build fails when a command has no recorded
// example, or a command with two forms has none in one of them.

import { describe, expect, it } from "vitest";
import {
	exampleProblems,
	type ExampleCheckInput,
} from "../../../../src/bot/site/example-check";

const none: ExampleCheckInput = {
	commands: [],
	pageless: [],
	pages: [],
	recorded: [],
};

describe("every command has an example", () => {
	it("a recorded example counts", () => {
		expect(
			exampleProblems({
				...none,
				commands: [{ name: "award", forms: ["text"] }],
				recorded: [{ file: "award.json", command: "award" }],
			}),
		).toEqual([]);
	});

	it("a command without one fails, unless it's hidden or says why", () => {
		expect(
			exampleProblems({
				...none,
				commands: [
					{ name: "stats", forms: ["text"] },
					{ name: "vote", forms: ["text"], hidden: true },
					{ name: "load", forms: ["text"], noExamples: "takes 30 s" },
				],
			}),
		).toEqual(["stats: no example"]);
	});

	it("a command with two forms needs an example of each, each saying its form", () => {
		const both = { name: "purge", forms: ["slash", "text"] as const };
		expect(
			exampleProblems({
				...none,
				commands: [both],
				recorded: [
					{ file: "purge.json", command: "purge", form: "slash" },
					{ file: "purge-text.json", command: "purge", form: "text" },
				],
			}),
		).toEqual([]);
		expect(
			exampleProblems({
				...none,
				commands: [both],
				recorded: [
					{ file: "purge.json", command: "purge", form: "slash" },
					{ file: "purge-many.json", command: "purge" },
				],
			}),
		).toEqual([
			'purge-many.json: purge has a slash and a text form: say which it uses ("form")',
			"purge: no example of its text form",
		]);
	});

	it("an example can't use a form its command doesn't have", () => {
		expect(
			exampleProblems({
				...none,
				commands: [{ name: "award", forms: ["text"] }],
				recorded: [
					{ file: "award.json", command: "award", form: "slash" },
				],
			}),
		).toEqual(["award.json: award has no slash form"]);
	});

	it("a slash-only command needs a recorded example, or its guide page's", () => {
		const input: ExampleCheckInput = {
			...none,
			pageless: [
				"autodelete add channel",
				"autodelete add role",
				"ticket setup",
				"diagnose",
			],
			pages: [
				{
					title: "autodelete add channel",
					hasExample: true,
				},
				{ title: "autodelete add role", hasExample: false },
			],
			recorded: [{ file: "ticket.json", command: "ticket setup" }],
		};
		expect(exampleProblems(input)).toEqual([
			'autodelete add role: no example (record one, or document it on a page titled "autodelete add role" with an example)',
			'diagnose: no example (record one, or document it on a page titled "diagnose" with an example)',
		]);
	});

	it("a recorded example must name a command", () => {
		expect(
			exampleProblems({
				...none,
				recorded: [{ file: "purg.json", command: "purg" }],
			}),
		).toEqual(['purg.json: recorded example for unknown command "purg"']);
	});
});
