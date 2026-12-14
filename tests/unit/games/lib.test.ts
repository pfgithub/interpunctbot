// src/bot/features/games/shared/button-games.ts: buttons as the games draw them, the name codec, play
// against yourself and declarative boards.

import { describe, expect, it } from "vitest";
import { element } from "../../../src/bot/framework";
import {
	parseCustomId,
	pressElement,
} from "../../../src/bot/framework/elements";
import { wireMessage, type Msg } from "../../../src/bot/framework/message";
import { testCtx } from "../../../src/bot/framework/testing";
import {
	board,
	btn,
	declarative,
	names,
	playAgainstYourself,
	type Game,
} from "../../../src/bot/features/games/shared/button-games";
import { memoryElements } from "../framework/helpers";

const wire = (m: Msg<string>) =>
	wireMessage({
		...m,
		rows: m.rows?.map((r) =>
			r.map((c) =>
				"on" in c
					? { ...c, on: undefined, customId: "X|" + String(c.on) }
					: c,
			),
		) as Msg["rows"],
	});

describe("game buttons", () => {
	it("labels, styles, and `disabled` only when given", () => {
		const json = wire(
			board("hi", [
				[
					btn("a", " ", "accept"),
					btn("b", "x", "deny", { disabled: false }),
					btn("c", "y", "primary", { emoji: "476514294075490306" }),
				],
			]),
		);
		expect(json.embeds).toEqual([]);
		expect(json.components[0]!.components).toEqual([
			{ type: 2, style: 3, custom_id: "#0#X|a", label: "​" },
			{
				type: 2,
				style: 4,
				custom_id: "#1#X|b",
				label: "x",
				disabled: false,
			},
			{
				type: 2,
				style: 1,
				custom_id: "#2#X|c",
				label: "y",
				emoji: { id: "476514294075490306" },
			},
		]);
	});

	it("a name's comma-separated parts are the custom_id's", () => {
		expect(names.encode("T,1,2")).toEqual(["T", "1", "2"]);
		expect(names.decode(["T", "1", "2"])).toBe("T,1,2");
		expect(names.decode([])).toBe("");
	});
});

type S = { n: number; by?: string };
const counter: Game<S> = element<S, string>({
	kind: "LIBTEST",
	...names,
	...declarative<S>((state) => ({
		content: "n=" + state.n,
		rows: [
			[
				{
					label: "+",
					style: "secondary",
					name: "ADD",
					press(ctx) {
						state.n++;
						state.by = ctx.user.id;
						return { state };
					},
				},
				{
					label: "copy",
					style: "secondary",
					name: "COPY",
					press: (ctx) => playAgainstYourself(counter, state, ctx),
				},
			],
		],
	})),
});

describe("declarative boards", () => {
	it("a press runs the pressed button's handler on the stored state", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements, userId: "7" });
		const created = await counter.create(ctx, { n: 1 });
		if (created.kind !== "reply") throw new Error(created.kind);
		const first = created.message.rows![0]![0];
		if (!("customId" in first)) throw new Error("no custom_id");
		const r = await pressElement(
			counter,
			parseCustomId(first.customId)!,
			[],
			ctx,
			{
				ownerIds: [],
			},
		);
		const rendered = r.responses[0]!;
		if (rendered.kind !== "update") throw new Error(rendered.kind);
		expect(rendered.message.text?.markdown).toBe("n=2");
		const id = parseCustomId(first.customId)!.id;
		expect(await elements.load(id)).toMatchObject({
			state: { n: 2, by: "7" },
		});
	});

	it("a name the board doesn't have redraws it; play against yourself offers a copy", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements });
		const id = await elements.insert("LIBTEST", { n: 5 }, 0);
		const press = (name: string, stage: number) =>
			pressElement(
				counter,
				{ id, stage, parts: names.encode(name) },
				[],
				ctx,
				{
					ownerIds: [],
				},
			);
		const redraw = await press("join_anyway", 0);
		expect(redraw.responses[0]!.kind).toBe("update");
		const copy = await press("COPY", 1);
		const offer = copy.responses[0]!;
		if (offer.kind !== "reply") throw new Error(offer.kind);
		expect(offer.visibility).toBe("private");
		expect(offer.message.text?.markdown).toBe(
			"You are already in the game.",
		);
		const join = offer.message.rows![0]![0];
		if (!("customId" in join)) throw new Error("no custom_id");
		const at = parseCustomId(join.customId)!;
		expect([at.kind, at.stage, at.parts]).toEqual([
			"LIBTEST",
			0,
			["join_anyway"],
		]);
		expect(at.id).not.toBe(id);
		expect(await elements.load(at.id)).toMatchObject({ state: { n: 5 } });
	});
});
