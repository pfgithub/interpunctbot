// The components editor's document model (demo/ui/editor/model.ts): what removing a part
// leaves, and where a dragged part may be dropped.

import { describe, expect, it } from "vitest";
import { COMPONENT as C, FLAG } from "../../../../../sim/flow/view";
import {
	createKeys,
	dropSpots,
	find,
	isFold,
	pathOf,
	remove,
	stripKeys,
	without,
	type Doc,
	type Item,
	type MessageDoc,
	type Part,
} from "../../../../../demo/ui/editor/model";

const text = (k: string, content = k): Part => ({
	_k: k,
	type: C.TEXT_DISPLAY,
	content,
});
const button = (k: string): Part => ({
	_k: k,
	type: C.BUTTON,
	style: 2,
	label: k,
	custom_id: k,
});
const v2 = (...components: Part[]): MessageDoc => ({
	flags: FLAG.V2,
	components,
});
const section = (k: string, texts: Part[], accessory: Part): Part => ({
	_k: k,
	type: C.SECTION,
	components: texts,
	accessory,
});

/** A document's shape in short: types and keys. */
function shape(d: Doc): unknown {
	const go = (x: Record<string, unknown>): unknown => {
		const kids = [
			...((x.components as Record<string, unknown>[] | undefined) ?? []),
			...((x.items as Record<string, unknown>[] | undefined) ?? []),
			...((x.options as Record<string, unknown>[] | undefined) ?? []),
			...((x.groups as Record<string, unknown>[] | undefined) ?? []),
		].map(go);
		const acc = x.accessory
			? [`>${String((x.accessory as { _k: string })._k)}`]
			: [];
		const name = String(x._k);
		return kids.length || acc.length ? [name, ...kids, ...acc] : name;
	};
	return (d.components ?? []).map((c) => go(c as Record<string, unknown>));
}

describe("keys", () => {
	it("gives every part a key and strips them for Discord", () => {
		const d = createKeys().assign(
			v2(
				{ type: C.TEXT_DISPLAY, content: "a" },
				{
					type: C.MEDIA_GALLERY,
					items: [{ media: { url: "x" } }],
				},
			),
		);
		expect(d.components?.[0]?._k).toBeDefined();
		expect(
			(d.components?.[1]?.items?.[0] as { _k?: string })._k,
		).toBeDefined();
		expect(JSON.stringify(stripKeys(d))).not.toContain("_k");
	});

	it("keeps a pasted document's keys, and gives new parts keys none of them has", () => {
		const partKeys = createKeys();
		const d = partKeys.assign(
			v2(
				{ type: C.TEXT_DISPLAY, content: "a", _k: "k900" },
				{
					type: C.TEXT_DISPLAY,
					content: "b",
				},
			),
		);
		const keys = (d.components ?? []).map((c) => c._k);
		expect(keys[0]).toBe("k900");
		expect(keys[1]).not.toBe("k900");
		// a later document's new parts don't take a key a part already has
		const more = partKeys.assign(
			v2({ type: C.TEXT_DISPLAY, content: "c" }),
		);
		expect(keys).not.toContain(more.components?.[0]?._k);
	});
});

describe("finding parts", () => {
	it("names where a part is, and its path in the JSON", () => {
		const d = v2(text("a"), {
			_k: "c",
			type: C.CONTAINER,
			components: [section("s", [text("t")], button("b"))],
		});
		expect(find(d, "t")).toMatchObject({ field: "components", index: 0 });
		expect(find(d, "t")?.owner?._k).toBe("s");
		expect(find(d, "b")).toMatchObject({ field: "accessory", index: -1 });
		expect(find(d, "c")?.owner).toBeNull();
		expect(pathOf(d, "a")).toBe("components/0");
		expect(pathOf(d, "t")).toBe("components/1/components/0/components/0");
		expect(pathOf(d, "b")).toBe("components/1/components/0/accessory");
		expect(pathOf(d, "nothing")).toBeUndefined();
	});
});

describe("remove", () => {
	it("a section's button: the section becomes its text", () => {
		const d = v2(section("s", [text("t")], button("b")));
		expect(remove(d, "b")?._k).toBe("b");
		expect(shape(d)).toEqual(["t"]);
	});
	it("a section's only text: the section becomes a row with its button", () => {
		const d = v2(section("s", [text("t")], button("b")));
		remove(d, "t");
		expect(d.components?.[0]?.type).toBe(C.ROW);
		expect(shape(d)).toEqual([["s", "b"]]);
	});
	it("a section's only text beside a thumbnail: it becomes a gallery", () => {
		const d = v2(
			section("s", [text("t")], {
				_k: "i",
				type: C.THUMBNAIL,
				media: { url: "u" },
			}),
		);
		remove(d, "t");
		expect(d.components?.[0]?.type).toBe(C.MEDIA_GALLERY);
		expect(shape(d)).toEqual([["s", "i"]]);
	});
	it("a section's only text and no accessory: the section goes", () => {
		const d = v2(
			{ _k: "s", type: C.SECTION, components: [text("t")] },
			text("u"),
		);
		remove(d, "t");
		expect(shape(d)).toEqual(["u"]);
	});
	it("a row's or gallery's last part: the row or gallery goes", () => {
		const d = v2(
			{ _k: "r", type: C.ROW, components: [button("b")] },
			{
				_k: "g",
				type: C.MEDIA_GALLERY,
				items: [{ _k: "i", media: { url: "u" } } as Item],
			},
		);
		remove(d, "b");
		remove(d, "i");
		expect(d.components).toEqual([]);
	});
});

describe("dropSpots", () => {
	it("a button: into rows, a row of its own anywhere, or beside a text", () => {
		const d = v2(text("t"), {
			_k: "r",
			type: C.ROW,
			components: [button("a")],
		});
		const { base, part } = without(
			v2(...(d.components ?? []), {
				_k: "r2",
				type: C.ROW,
				components: [button("b")],
			}),
			"b",
		)!;
		const shapes = dropSpots(base, part).map(shape);
		// into the row: before and after its button
		expect(shapes).toContainEqual(["t", ["r", "b", "a"]]);
		expect(shapes).toContainEqual(["t", ["r", "a", "b"]]);
		// a row of its own, at the top
		expect(shapes).toContainEqual([["r-b", "b"], "t", ["r", "a"]]);
		// beside the text: a section
		expect(shapes).toContainEqual([
			["s-t", "t", ">b"],
			["r", "a"],
		]);
	});
	it("a text left of a lone button or image: a section", () => {
		const d = v2(
			{ _k: "r", type: C.ROW, components: [button("b")] },
			{
				_k: "g",
				type: C.MEDIA_GALLERY,
				items: [{ _k: "i", media: { url: "u" } } as Item],
			},
		);
		const shapes = dropSpots(d, text("t")).map(shape);
		expect(shapes).toContainEqual([
			["s-t", "t", ">b"],
			["g", "i"],
		]);
		expect(shapes).toContainEqual([
			["r", "b"],
			["s-t", "t", ">i"],
		]);
	});
	it("a full row takes no more buttons", () => {
		const row: Part = {
			_k: "r",
			type: C.ROW,
			components: ["1", "2", "3", "4", "5"].map(button),
		};
		const shapes = dropSpots(v2(row), button("b")).map(shape);
		// only rows of its own: before or after the full row
		expect(shapes).toEqual([
			[
				["r-b", "b"],
				["r", "1", "2", "3", "4", "5"],
			],
			[
				["r", "1", "2", "3", "4", "5"],
				["r-b", "b"],
			],
		]);
	});
	it("an image: into galleries, a gallery of its own, or a thumbnail beside a text", () => {
		const shapes = dropSpots(v2(text("t")), {
			_k: "i",
			media: { url: "u" },
		}).map(shape);
		expect(shapes).toContainEqual([["g-i", "i"], "t"]);
		expect(shapes).toContainEqual([["s-t", "t", ">i"]]);
	});
	it("an option: only into the open select", () => {
		const sel: Part = {
			_k: "sel",
			type: C.STRING_SELECT,
			options: [{ _k: "o1", label: "1", value: "1" } as never],
		};
		const d = v2({ _k: "r", type: C.ROW, components: [sel] });
		const opt = { _k: "o2", label: "2", value: "2" };
		expect(dropSpots(d, opt, null)).toEqual([]);
		expect(dropSpots(d, opt, "sel").map(shape)).toEqual([
			[["r", ["sel", "o2", "o1"]]],
			[["r", ["sel", "o1", "o2"]]],
		]);
	});
	it("a container doesn't go in a container", () => {
		const box = (k: string): Part => ({
			_k: k,
			type: C.CONTAINER,
			components: [],
		});
		const shapes = dropSpots(v2(box("c1")), box("c2")).map(shape);
		expect(shapes).toEqual([
			["c2", "c1"],
			["c1", "c2"],
		]);
	});
	it("each spot is a separate document", () => {
		const d = v2(text("t"));
		const spots = dropSpots(d, button("b"));
		expect(new Set(spots).size).toBe(spots.length);
		expect(find(d, "b")).toBeUndefined();
	});
});

describe("collapsibles and overflow menus", () => {
	const menu = (k: string, ...groups: string[][]): Part => ({
		_k: k,
		type: C.OVERFLOW_MENU,
		groups: groups.map((items, i) => ({
			_k: `${k}g${i}`,
			components: items.map((name) => ({
				_k: name,
				type: C.MENU_ACTION_ITEM,
				label: name,
				custom_id: name,
			})),
		})),
	});
	const fold = (k: string, ...blocks: Part[]): Item => ({
		_k: k,
		label: k,
		components: blocks,
	});
	const collapsible = (k: string, ...parts: Item[]): Part => ({
		_k: k,
		type: C.COLLAPSIBLE,
		items: parts,
	});

	it("a collapsible's part is a fold, a menu's group isn't", () => {
		const d = v2(collapsible("c", fold("f", text("t"))), {
			_k: "r",
			type: C.ROW,
			components: [menu("m", ["a"])],
		});
		expect(isFold(d, find(d, "f")!.part)).toBe(true);
		expect(isFold(d, find(d, "mg0")!.part)).toBe(false);
		expect(isFold(d, find(d, "t")!.part)).toBe(false);
	});
	it("a menu's last item takes its group, then the menu, then the row", () => {
		const d = v2({
			_k: "r",
			type: C.ROW,
			components: [menu("m", ["a"], ["b"])],
		});
		remove(d, "a");
		expect(shape(d)).toEqual([["r", ["m", ["mg1", "b"]]]]);
		remove(d, "b");
		expect(d.components).toEqual([]);
	});
	it("a collapsible's part keeps its place when emptied, and its last part takes the collapsible", () => {
		const d = v2(collapsible("c", fold("f", text("t"))));
		remove(d, "t");
		expect(shape(d)).toEqual([["c", "f"]]);
		remove(d, "f");
		expect(d.components).toEqual([]);
	});
	it("a block goes into a collapsible's part, a container doesn't", () => {
		const d = v2(collapsible("c", fold("f")));
		expect(dropSpots(d, text("t")).map(shape)).toContainEqual([
			["c", ["f", "t"]],
		]);
		const box: Part = { _k: "x", type: C.CONTAINER, components: [] };
		expect(dropSpots(d, box).map(shape)).toEqual([
			["x", ["c", "f"]],
			[["c", "f"], "x"],
		]);
	});
	it("a menu item: only into the open menu's groups", () => {
		const d = v2({
			_k: "r",
			type: C.ROW,
			components: [menu("m", ["a"], ["b"])],
		});
		const item: Part = {
			_k: "n",
			type: C.MENU_ACTION_ITEM,
			label: "n",
			custom_id: "n",
		};
		expect(dropSpots(d, item, null)).toEqual([]);
		expect(dropSpots(d, item, "m").map(shape)).toEqual([
			[["r", ["m", ["mg0", "n", "a"], ["mg1", "b"]]]],
			[["r", ["m", ["mg0", "a", "n"], ["mg1", "b"]]]],
			[["r", ["m", ["mg0", "a"], ["mg1", "n", "b"]]]],
			[["r", ["m", ["mg0", "a"], ["mg1", "b", "n"]]]],
		]);
	});
	it("a full menu takes no more items", () => {
		const d = v2({
			_k: "r",
			type: C.ROW,
			components: [menu("m", ["1", "2", "3", "4", "5", "6", "7", "8"])],
		});
		const item: Part = {
			_k: "n",
			type: C.MENU_ACTION_ITEM,
			label: "n",
			custom_id: "n",
		};
		expect(dropSpots(d, item, "m")).toEqual([]);
	});
	it("a collapsible's part: into any collapsible", () => {
		const d = v2(collapsible("c", fold("f")));
		expect(dropSpots(d, fold("g")).map(shape)).toEqual([
			[["c", "g", "f"]],
			[["c", "f", "g"]],
		]);
	});
});
