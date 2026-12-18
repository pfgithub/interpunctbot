// demo/ui/review/order.ts: the review list's order, which Next follows.
import { expect, test } from "vitest";
import { layout, nextKey } from "../../../demo/ui/review/order.ts";

const s = (key: string) => ({
	key,
	group: /^[^.@]+/.exec(key)![0],
	section: key.includes("@") ? "" : key.split(".").slice(1, -1).join("."),
});
// in the catalogs' order: sections first, the area's own strings after them
const items = [
	"a.rule.one",
	"a.title",
	"a@shared",
	"a.rule.two",
	"a.other.x",
	"a.end",
	"b.only",
	"c.x.y",
].map(s);

test("the list puts an area's own strings first, then its sections in order", () => {
	expect(
		layout(items).map((a) => [
			a.group,
			a.sections.map((x) => [x.section, x.strings.map((y) => y.key)]),
		]),
	).toEqual([
		[
			"a",
			[
				["", ["a.title", "a.end"]],
				["rule", ["a.rule.one", "a.rule.two"]],
				["@", ["a@shared"]],
				["other", ["a.other.x"]],
			],
		],
		["b", [["", ["b.only"]]]],
		["c", [["x", ["c.x.y"]]]],
	]);
});

test("Next goes through the list as it shows, leaving out folded areas", () => {
	const areas = layout(items);
	const walk = (open: (g: string) => boolean, from: string) => {
		const out = [from];
		for (;;) {
			const next = nextKey(areas, (a) => open(a.group), out.at(-1));
			if (next === undefined || next === from) return out;
			out.push(next);
		}
	};
	expect(walk(() => true, "a.title")).toEqual([
		"a.title",
		"a.end",
		"a.rule.one",
		"a.rule.two",
		"a@shared",
		"a.other.x",
		"b.only",
		"c.x.y",
	]);
	expect(walk((g) => g !== "b", "a.other.x")).toEqual([
		"a.other.x",
		"c.x.y",
		"a.title",
		"a.end",
		"a.rule.one",
		"a.rule.two",
		"a@shared",
	]);
	expect(nextKey(areas, () => true, "gone")).toBe("a.title");
	expect(nextKey(layout([s("a.x")]), () => true, "a.x")).toBeUndefined();
});
