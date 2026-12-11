// Element routes (routes.ts): old custom_ids that press persistent elements, and an
// element's error style.

import { describe, expect, it } from "vitest";
import {
	button,
	element,
	elementRoute,
	fail,
} from "../../../src/bot/framework";
import { fwHarness, press } from "./fwharness";

const counter = element<{ count: number }, string>({
	kind: "LCOUNT",
	usageKey: "OLDGAME",
	encode: (m) => m.split(","),
	decode: (parts) => parts.join(","),
	render: (s) => ({
		text: undefined,
		rows: [[button({ label: String(s.count), on: "add,1" })]],
	}),
	update: (s, m) =>
		m === "add,1"
			? { state: { count: s.count + 1 } }
			: { response: fail("no") },
});
const fancy = element<object, string>({
	kind: "LFANCY",
	errorStyle: "fancy",
	encode: (m) => [m],
	decode: ([m]) => m,
	render: () => ({ text: undefined, rows: [] }),
	update: () => ({ response: fail("nope") }),
});
// `OLD|<id base 36>|<kind>|<stage>|<name>`, as the button games' GAME ids
const old = elementRoute({
	prefix: "OLD",
	parse([id, kind, stage, name]) {
		if (kind === undefined) return undefined;
		return {
			kind,
			id: parseInt(id!, 36),
			stage:
				stage !== undefined && /^\d+$/.test(stage) ? +stage : undefined,
			parts: name?.split(",") ?? [],
		};
	},
});

const setup = () =>
	fwHarness([{ name: "t", elements: [counter, fancy], routes: [old] }]);
const lastContent = (h: Awaited<ReturnType<typeof setup>>) => {
	const r = h.sent.at(-1)!;
	if (!("respond" in r) || !("data" in r.respond))
		throw new Error("no answer");
	return (r.respond.data as { content?: string }).content;
};

describe("element routes", () => {
	it("an old custom_id presses the element at its id and stage", async () => {
		const h = await setup();
		const id = await h.elements.insert("LCOUNT", { count: 4 }, 0);
		await h.handle(press(`#3#OLD|${id.toString(36)}|LCOUNT|0|add,1`));
		const r = h.sent.at(-1) as { respond: any }; // eslint-disable-line @typescript-eslint/no-explicit-any -- the JSON sent
		expect(r.respond.type).toBe(7);
		const b = r.respond.data.components[0].components[0];
		expect(b.label).toBe("5");
		// rendered again with the element's own custom_ids, at the next stage
		expect(b.custom_id).toBe(`#0#E|LCOUNT|${id.toString(36)}|1|add,1`);
		// the old button is an older stage now: it redraws the current state
		await h.handle(press(`#3#OLD|${id.toString(36)}|LCOUNT|0|add,1`));
		const again = h.sent.at(-1) as { respond: any }; // eslint-disable-line @typescript-eslint/no-explicit-any -- the JSON sent
		expect(again.respond.type).toBe(7);
		expect(again.respond.data.components[0].components[0]).toMatchObject({
			label: "5",
			custom_id: `#0#E|LCOUNT|${id.toString(36)}|1|add,1`,
		});
		expect((await h.elements.load(id))!.stage).toBe(1);
	});

	it("a kind that isn't an element is no longer active; bad parts redraw, or no longer exist", async () => {
		const h = await setup();
		await h.handle(press("OLD|1|PANL|0|x"));
		expect(lastContent(h)).toBe(
			"<:error:508841130503438356> This button is no longer active.",
		);
		const id = await h.elements.insert("LCOUNT", { count: 4 }, 0);
		await h.handle(press(`OLD|${id.toString(36)}|LCOUNT|x|x`));
		expect(
			(h.sent.at(-1) as { respond: { type: number } }).respond.type,
		).toBe(7);
		expect((await h.elements.load(id))!.stage).toBe(0);
		await h.handle(press("OLD|1|LCOUNT"));
		expect(lastContent(h)).toBe(
			"<:error:508841130503438356> This game no longer exists.",
		);
		await h.handle(press("OLD|zz|LCOUNT|0|add,1"));
		expect(lastContent(h)).toBe(
			"<:error:508841130503438356> This game no longer exists.",
		);
	});

	it("an element's errors in its style", async () => {
		const h = await setup();
		const id = await h.elements.insert("LFANCY", {}, 0);
		await h.handle(press(`E|LFANCY|${id.toString(36)}|0|x`));
		expect(lastContent(h)).toBe("× Error: nope");
	});
});

describe("ctx.message and ctx.element", () => {
	it("a press knows the message it was on, and the element's row", async () => {
		let seen: unknown;
		const spy = element<object, string>({
			kind: "LSPY",
			encode: (m) => [m],
			decode: ([m]) => m,
			render: () => ({ text: undefined, rows: [] }),
			update: (_s, _m, ctx) => {
				seen = [ctx.message?.id, ctx.element];
				return {};
			},
		});
		const h = await fwHarness([{ name: "t", elements: [spy] }]);
		const id = await h.elements.insert("LSPY", {}, 0);
		await h.handle(press(`E|LSPY|${id.toString(36)}|0|x`));
		expect(seen).toEqual(["40", { id, stage: 0 }]);
	});
});
