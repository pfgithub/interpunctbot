// src/docs/example-check.ts: the website build fails when a command has no example.

import { describe, expect, it } from "vitest";
import {
	exampleProblems,
	type ExampleCheckInput,
} from "../../src/docs/example-check";

const none: ExampleCheckInput = {
	commands: [],
	pageless: [],
	pages: [],
	recorded: [],
};

describe("every command has an example", () => {
	it("a hand-written or recorded example counts", () => {
		expect(
			exampleProblems({
				...none,
				commands: [
					{ name: "purge", examples: 0 },
					{ name: "slowmode set", examples: 1 },
				],
				recorded: ["purge"],
			}),
		).toEqual([]);
	});

	it("a command without one fails, unless it's hidden or says why", () => {
		expect(
			exampleProblems({
				...none,
				commands: [
					{ name: "stats", examples: 0 },
					{ name: "vote", examples: 0, hidden: true },
					{ name: "load", examples: 0, noExamples: "takes 30 s" },
				],
			}),
		).toEqual(["stats: no example"]);
	});

	it("a slash-only command needs a recorded example, its text form's, or its guide page's", () => {
		const input: ExampleCheckInput = {
			commands: [{ name: "spoiler", examples: 1 }],
			pageless: [
				"spoiler",
				"autodelete add channel",
				"autodelete add role",
				"ticket setup",
				"diagnose",
			],
			pages: [
				{
					title: "autodelete add channel",
					body: "{ExampleUserMessage|autodelete add 1s channel #a}",
				},
				{ title: "autodelete add role", body: "no example here" },
			],
			recorded: ["ticket setup"],
		};
		expect(exampleProblems(input)).toEqual([
			'autodelete add role: no example (record one, or document it on a page titled "autodelete add role" with an example)',
			'diagnose: no example (record one, or document it on a page titled "diagnose" with an example)',
		]);
	});

	it("a recorded example must name a command", () => {
		expect(exampleProblems({ ...none, recorded: ["purg"] })).toEqual([
			'recorded example for unknown command "purg"',
		]);
	});
});
