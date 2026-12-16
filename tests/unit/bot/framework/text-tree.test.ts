import { describe, expect, it } from "vitest";
import {
	render,
	segments,
	splitParts,
	str,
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
