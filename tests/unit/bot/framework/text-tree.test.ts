import { describe, expect, it } from "vitest";
import {
	bindCalls,
	parseCalls,
	render,
	segments,
	splitParts,
	str,
	type RenderOptions,
	type TextNode,
} from "../../../../src/bot/framework/text-tree";

const piece = (strings: string[], ...values: TextNode[]): TextNode => ({
	k: "piece",
	strings,
	values,
});
const entry = (key: string, node: TextNode): TextNode => ({
	k: "entry",
	key,
	node,
});

/** Where each part of the text came from: its text and the keys it is in. */
const keyed = (node: TextNode) =>
	segments(node).map((s) => [
		s.text,
		s.owners.flatMap((o) => (o.k === "entry" ? [o.key] : [])).join(" "),
	]);

describe("render", () => {
	const sentence = entry(
		"a.sentence",
		piece(
			["Slowmode in ", " is ", "."],
			str("#general"),
			entry("a.duration", piece(["5 ", ""], str("minutes"))),
		),
	);

	it("puts a template's text and its values together", () => {
		expect(render(sentence)).toBe("Slowmode in #general is 5 minutes.");
	});

	it("says which entry each part came from", () => {
		expect(keyed(sentence)).toEqual([
			["Slowmode in ", "a.sentence"],
			["#general", "a.sentence"],
			[" is ", "a.sentence"],
			["5 ", "a.sentence a.duration"],
			["minutes", "a.sentence a.duration"],
			[".", "a.sentence"],
		]);
	});

	it("renders a piece written otherwise", () => {
		expect(
			render(sentence, {
				piece: (p) =>
					p.strings[0] === "Slowmode in "
						? { strings: ["", " waits ", "!"], values: p.values }
						: undefined,
			}),
		).toBe("#general waits 5 minutes!");
	});

	it("puts marks around each entry (the pseudo-locale)", () => {
		expect(render(sentence, { entry: { open: "⟦", close: "⟧" } })).toBe(
			"⟦Slowmode in #general is ⟦5 minutes⟧.⟧",
		);
	});

	it("escapes plain text as markdown, each escape with the text it is in", () => {
		const node: TextNode = {
			k: "escape",
			node: { k: "seq", nodes: [entry("a.b", str("*a")), str("_b")] },
		};
		expect(render(node)).toBe("\\*a\\_b");
		expect(keyed(node)).toEqual([
			["\\*a", "a.b"],
			["\\_b", ""],
		]);
	});

	it("cuts to a length, ending in … or the given mark", () => {
		const node = str("abcdef");
		expect(render({ k: "cut", max: 4, node })).toBe("abc…");
		expect(render({ k: "cut", max: 4, node, mark: "" })).toBe("abcd");
		expect(render({ k: "cut", max: 6, node })).toBe("abcdef");
	});
});

/** How replies were split at newlines, as strings: what splitParts must match. */
function splitAsStrings(text: string, max: number): string[] {
	if (text.length <= max) return [text];
	const lines = text.split("\n").flatMap((line) => {
		const pieces: string[] = [];
		for (let i = 0; i < line.length; i += max)
			pieces.push(line.substring(i, i + max));
		return pieces.length ? pieces : [line];
	});
	const parts: string[] = [];
	let part = "";
	for (const line of lines) {
		if (part && (part + "\n" + line).length > max) {
			parts.push(part);
			part = "";
		}
		part += (part ? "\n" : "") + line;
	}
	return [...parts, part].filter((p) => p);
}

describe("splitParts", () => {
	it("splits at newlines into parts of at most max characters", () => {
		const text = "aaaa\nbb\n\ncccccccccc\nd";
		expect(
			splitParts(text, 6).map((p) => text.slice(p.start, p.end)),
		).toEqual(["aaaa", "bb\n", "cccccc", "cccc\nd"]);
	});

	it("splits as replies were split, for any text", () => {
		let seed = 1;
		const random = () => {
			seed = (seed * 48271) % 2147483647;
			return seed / 2147483647;
		};
		for (let i = 0; i < 2000; i++) {
			const max = 1 + Math.floor(random() * 12);
			const length = Math.floor(random() * 60);
			let text = "";
			for (let j = 0; j < length; j++)
				text += random() < 0.3 ? "\n" : "ab"[Math.floor(random() * 2)];
			const parts = splitParts(text, max).map((p) =>
				text.slice(p.start, p.end),
			);
			expect([text, max, parts]).toEqual([
				text,
				max,
				splitAsStrings(text, max),
			]);
		}
	});

	it("gives each part as a part node, with the entries it came from", () => {
		const node = entry("a.long", str("aaaa\nbbbb"));
		expect(keyed({ k: "part", max: 6, n: 1, node })).toEqual([
			["bbbb", "a.long"],
		]);
	});
});

describe("helper calls", () => {
	const text = (strings: string[], values: TextNode[] = []): TextNode => ({
		k: "piece",
		strings,
		values,
		id: "x",
	});
	const shown = (fn: string, args: readonly string[]) =>
		str(`<${fn}:${args.join(",")}>`);

	it("a call of a helper is read, with values and calls in its arguments", () => {
		expect(
			parseCalls(["Use {Command|purge {Required|", "}} now {Nope|x}."]),
		).toEqual([
			{ text: "Use " },
			{
				fn: "Command",
				source: "{Command|purge {Required|${…}}}",
				args: [
					[
						{ text: "purge " },
						{
							fn: "Required",
							source: "{Required|${…}}",
							args: [[{ value: 0 }]],
						},
					],
				],
			},
			{ text: " now {Nope|x}." },
		]);
		expect(parseCalls(["{Interpunct} {Command|x"])).toEqual([
			{ fn: "Interpunct", args: [], source: "{Interpunct}" },
			{ text: " {Command|x" },
		]);
	});

	it("a code span is literal: a helper's name in one is text", () => {
		expect(
			parseCalls([
				"Put `{Mention}` or ``{Interpunct",
				"}`` here, {Interpunct}",
			]),
		).toEqual([
			{ text: "Put `{Mention}` or ``{Interpunct" },
			{ value: 0 },
			{ text: "}`` here, " },
			{ fn: "Interpunct", args: [], source: "{Interpunct}" },
		]);
		expect(parseCalls(["a ` {Interpunct}"])).toEqual([
			{ text: "a ` " },
			{ fn: "Interpunct", args: [], source: "{Interpunct}" },
		]);
	});

	it("a bound text shows each call's result, its values in place", () => {
		const bound = bindCalls(
			text(["", " uses {Command|", "}."], [str("Bob"), str("purge")]),
			shown,
		);
		expect(render(bound)).toBe("Bob uses <Command:purge>.");
	});

	it("a text without calls stays as it is", () => {
		const p = text(["Hi."]);
		expect(bindCalls(p, shown)).toEqual(p);
	});

	it("written otherwise, a known call keeps its result and a new one shows as written", () => {
		const source = text(["", " uses {Command|purge}."], [str("Bob")]);
		const bound = bindCalls(source, shown);
		const o: RenderOptions = {
			piece: (p) =>
				p === source
					? {
							strings: [
								"{Command|purge} and {Interpunct} for ",
								"",
							],
							values: [str("Bob")],
						}
					: undefined,
		};
		expect(render(bound, o)).toBe(
			"<Command:purge> and {Interpunct} for Bob",
		);
	});

	it("the text a bound text shows is its own, for the review", () => {
		const bound = bindCalls(text(["Use {Interpunct}."]), shown);
		expect(
			segments(bound).map((s) => [
				s.text,
				s.owners.map((o) => o.k).join(),
			]),
		).toEqual([
			["Use ", "piece"],
			["<Interpunct:>", "piece"],
			[".", "piece"],
		]);
	});
});
