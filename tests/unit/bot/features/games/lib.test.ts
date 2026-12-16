// The games' shared pieces (src/bot/features/games/shared): buttons as the games draw them,
// the name codec, a game's message (one box: its text, then its rows of buttons), play
// against yourself and declarative boards.

import { describe, expect, it } from "vitest";
import {
	element,
	fixedText,
	userPlain,
	userText,
	markdownOf,
} from "../../../../../src/bot/framework";
import { parseCustomId } from "../../../../../src/bot/framework/elements/custom-id";
import { pressElement } from "../../../../../src/bot/framework/elements/press";
import type { InnerBlock } from "../../../../../src/bot/framework/layout";
import {
	wireMessage,
	type LegacyMessage,
} from "../../../../../src/bot/framework/message";
import { testCtx } from "../../../helpers/test-ctx";
import { isLayout, type View } from "../../../../../src/bot/framework/view";
import { gameButton } from "../../../../../src/bot/features/games/shared/buttons";
import { declarativeBoard } from "../../../../../src/bot/features/games/shared/declarative-board";
import {
	buttonNameCodec,
	gameMessage,
	type Game,
} from "../../../../../src/bot/features/games/shared/game";
import { playAgainstYourself } from "../../../../../src/bot/features/games/shared/lobby";
import { memoryElements } from "../../../helpers/memory-db";

const wire = (m: LegacyMessage<string>) =>
	wireMessage({
		...m,
		rows: m.rows?.map((r) =>
			r.map((c) =>
				"on" in c
					? { ...c, on: undefined, customId: "X|" + String(c.on) }
					: c,
			),
		) as LegacyMessage["rows"],
	});

/** A game message's box: its text, then its rows. */
function box(v: View<unknown>): InnerBlock<unknown>[] {
	if (!isLayout(v)) throw new Error("a game message is a layout");
	const [b] = v.layout;
	if (b?.type !== "container") throw new Error("no box");
	return b.blocks;
}
const textOf = (v: View<unknown>) => {
	const [t] = box(v);
	return t?.type === "text" ? markdownOf(t.text) : undefined;
};
const firstButton = (v: View<unknown>) => {
	const r = box(v).find((b) => b.type === "row");
	if (r?.type !== "row") throw new Error("no buttons");
	return r.row[0];
};

describe("game buttons", () => {
	it("a game message is one box: the text, then the rows", () => {
		const v = gameMessage(userText("hi"), [
			[gameButton("a", fixedText("a"), "accept")],
			[],
		]);
		expect(textOf(v)).toBe("hi");
		// empty rows are left out
		expect(box(v).map((b) => b.type)).toEqual(["text", "row"]);
	});

	it("labels, styles, and `disabled` only when given", () => {
		const json = wire({
			rows: [
				[
					gameButton("a", fixedText(" "), "accept"),
					gameButton("b", fixedText("x"), "deny", {
						disabled: false,
					}),
					gameButton("c", fixedText("y"), "primary", {
						emoji: "476514294075490306",
					}),
				],
			],
		});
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
		expect(buttonNameCodec.encode("T,1,2")).toEqual(["T", "1", "2"]);
		expect(buttonNameCodec.decode(["T", "1", "2"])).toBe("T,1,2");
		expect(buttonNameCodec.decode([])).toBe("");
	});
});

type S = { n: number; by?: string };
const counter: Game<S> = element<S, string>({
	kind: "LIBTEST",
	...buttonNameCodec,
	...declarativeBoard<S>((state) => ({
		content: userText("n=" + state.n),
		rows: [
			[
				{
					label: fixedText("+"),
					style: "secondary",
					name: "ADD",
					press(ctx) {
						state.n++;
						state.by = ctx.user.id;
						return { state };
					},
				},
				{
					label: userPlain("copy"),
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
		const first = firstButton(created.message);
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
		expect(textOf(rendered.message)).toBe("n=2");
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
				{ id, stage, parts: buttonNameCodec.encode(name) },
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
		expect(textOf(offer.message)).toBe("You are already in the game.");
		const join = firstButton(offer.message);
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
