// src/bot/framework/elements/: the custom_id codec and the press path against a real
// (in-memory SQLite) `elements` table.

import { asChannelId } from "../../helpers/ids";
import { describe, expect, it } from "vitest";
import type { Ctx } from "../../../../src/bot/framework/context";
import { element, type Update } from "../../../../src/bot/framework/elements";
import { parseCustomId } from "../../../../src/bot/framework/elements/custom-id";
import { pressElement } from "../../../../src/bot/framework/elements/press";
import { Input } from "../../../../src/bot/framework/input";
import { button, modal } from "../../../../src/bot/framework/message";
import { labelled, textInput } from "../../../../src/bot/framework/modal";
import { reply, type Response } from "../../../../src/bot/framework/response";
import { testCtx } from "../../helpers/test-ctx";
import { memoryDb, memoryElements } from "../../helpers/memory-db";
import { markdownOf } from "../../../../src/bot/framework";

type Msg = { t: "add"; n: number } | { t: "say"; text: string };
const counter = element<{ count: number }, Msg>({
	kind: "TESTCOUNT",
	encode: (m) => (m.t === "add" ? ["a", String(m.n)] : ["s"]),
	decode([tag, value]) {
		if (tag === "a" && value !== undefined && /^\d+$/.test(value))
			return { t: "add", n: +value };
		if (tag === "s" && value !== undefined)
			return { t: "say", text: value };
		return undefined;
	},
	requires: { guild: true },
	render: (s) => ({
		text: undefined,
		rows: [[button({ label: String(s.count), on: { t: "add", n: 1 } })]],
	}),
	update(s, m) {
		if (m.t === "say")
			return {
				response: { kind: "reply", visibility: "private", message: {} },
			};
		return { state: { count: s.count + m.n } };
	},
});

const customIdOf = (r: Response) => {
	if (r.kind !== "reply" && r.kind !== "update") throw new Error(r.kind);
	const b = r.message.rows![0]![0];
	if (!("customId" in b)) throw new Error("no custom_id");
	return b.customId;
};
const errorOf = (r: Response) =>
	r.kind === "error" ? markdownOf(r.error.text) : r.kind;

async function setup() {
	const elements = await memoryElements();
	const ctx = testCtx({ elements, now: 1000 });
	const created = await counter.create(ctx, { count: 0 });
	// pressed on a (legacy) message, which a press that can't act redraws
	const press = (id: string, inputs: string[] = [], c = ctx) =>
		pressElement(counter, parseCustomId(id)!, inputs, c, {
			ownerIds: [],
			message: { layout: false },
		});
	return { elements, ctx, created, press };
}

describe("custom_ids", () => {
	it("E|kind|id base 36|stage|parts", async () => {
		const { created } = await setup();
		const id = customIdOf(created);
		expect(id).toMatch(/^E\|TESTCOUNT\|[0-9a-z]+\|0\|a,1$/);
		// ids start above what `games` can hold, so copied games keep theirs
		expect(parseCustomId(id)!.id).toBe(2 ** 31);
		expect(parseCustomId("E|K|zz|3|a,b")).toEqual({
			kind: "K",
			id: 36 * 35 + 35,
			stage: 3,
			parts: ["a", "b"],
		});
		expect(parseCustomId("E|K|zz|3|")!.parts).toEqual([]);
		for (const bad of [
			"GAME|1|TTT|0|x",
			"E|K|0|1|x",
			"E|K|1|x|a",
			"E|K|1|1",
			"E|K|1|1|a|b",
		])
			expect(parseCustomId(bad)).toBeUndefined();
	});

	it("refuses parts that would break the format, and bad kinds", async () => {
		const bad = element<null, string>({
			kind: "BAD",
			encode: (m) => [m],
			decode: ([m]) => m,
			render: () => ({ rows: [[button({ label: "x", on: "a,b" })]] }),
			update: () => ({}),
		});
		const elements = await memoryElements();
		await expect(bad.create(testCtx({ elements }), null)).rejects.toThrow(
			/can't be in a custom_id/,
		);
		expect(() => element({ ...bad, kind: "has space" })).toThrow(/kind/);
	});
});

describe("pressing", () => {
	it("updates the stored state and re-renders at the next stage", async () => {
		const { created, press } = await setup();
		const first = await press(customIdOf(created));
		expect(first.denied).toBe(false);
		expect(first.responses).toHaveLength(1);
		const next = customIdOf(first.responses[0]!);
		expect(first.responses[0]!.kind).toBe("update");
		expect(parseCustomId(next)!.stage).toBe(1);
		const second = await press(next);
		const rendered = second.responses[0]!;
		if (rendered.kind !== "update") throw new Error(rendered.kind);
		expect(rendered.message.rows![0]![0]).toMatchObject({ label: "2" });
	});

	it("an older render redraws the current state and does nothing else; a missing row no longer exists", async () => {
		const { created, press, elements } = await setup();
		const id = customIdOf(created);
		const { id: row } = parseCustomId(id)!;
		await press(id);
		const stale = await press(id);
		expect(stale).toMatchObject({ denied: false, stale: "redrawn" });
		expect(stale.responses).toHaveLength(1);
		const r = stale.responses[0]!;
		if (r.kind !== "update") throw new Error(r.kind);
		expect(r.message.rows![0]![0]).toMatchObject({ label: "1" });
		expect(parseCustomId(customIdOf(r))).toMatchObject({ stage: 1 });
		expect((await elements.load(row))!.stage).toBe(1);
		// its buttons act again
		expect((await press(customIdOf(r))).stale).toBeUndefined();
		expect((await elements.load(row))!.stage).toBe(2);
		expect(
			errorOf((await press("E|TESTCOUNT|1|0|a,1")).responses[0]!),
		).toBe(
			"These buttons stopped working because nobody used them for 90 days. Use the command again to get new ones.",
		);
		// a row of another kind under this id: nothing of it is drawn
		const other = await elements.insert("OTHER", {}, 0);
		const otherKind = await press(
			`E|TESTCOUNT|${other.toString(36)}|0|a,1`,
		);
		expect(otherKind.stale).toBe("refused");
		expect(errorOf(otherKind.responses[0]!)).toBe(
			"This message is out of date, and I couldn't update it. Use the command again to get a new one.",
		);
	});

	it("parts the element doesn't understand redraw too, at the current stage", async () => {
		const { created, press, elements } = await setup();
		const id = customIdOf(created);
		const r = await press(id.replace(/a,1$/, "zz"));
		expect(r).toMatchObject({
			stale: "redrawn",
			responses: [{ kind: "update" }],
		});
		expect((await elements.load(parseCustomId(id)!.id))!.stage).toBe(0);
	});

	it("an older render whose stored state no longer renders: no longer active, and the error is returned to report", async () => {
		const { created, press, elements } = await setup();
		const id = customIdOf(created);
		const { id: row } = parseCustomId(id)!;
		await elements.advance(row, 0, null, 0);
		const r = await press(id);
		expect(r.stale).toBe("refused");
		expect(r.error).toBeInstanceOf(TypeError);
		expect(errorOf(r.responses[0]!)).toBe(
			"This message is out of date, and I couldn't update it. Use the command again to get a new one.",
		);
	});

	it("a redraw checks requires; without a message to update it is refused", async () => {
		const { created, press, elements } = await setup();
		const id = customIdOf(created);
		await press(id);
		const dm = testCtx({ elements, guildId: null });
		expect(await press(id, [], dm)).toMatchObject({
			denied: true,
			stale: "refused",
		});
		// a modal opened from a slash command: no message
		const r = await pressElement(
			counter,
			parseCustomId(id)!,
			[],
			testCtx({ elements }),
			{
				ownerIds: [],
			},
		);
		expect(r.stale).toBe("refused");
		expect(errorOf(r.responses[0]!)).toBe(
			"This message is out of date, and I couldn't update it. Use the command again to get a new one.",
		);
	});

	it("a layout message isn't redrawn as a legacy message", async () => {
		const { created, elements } = await setup();
		const id = customIdOf(created);
		const { id: row } = parseCustomId(id)!;
		await elements.advance(row, 0, { count: 2 }, 0);
		const r = await pressElement(
			counter,
			parseCustomId(id)!,
			[],
			testCtx({ elements }),
			{
				ownerIds: [],
				message: { layout: true },
			},
		);
		expect(r.stale).toBe("refused");
	});

	it("checks requires against the presser", async () => {
		const { created, press, elements } = await setup();
		const dm = testCtx({ elements, guildId: null });
		const r = await press(customIdOf(created), [], dm);
		expect(r.denied).toBe(true);
		expect(errorOf(r.responses[0]!)).toBe(
			"You can only do that in a server, not in DMs.",
		);
	});

	it("an answer without a state change leaves the stage; inputs are appended", async () => {
		const { created, press } = await setup();
		const at0 = parseCustomId(customIdOf(created))!;
		const say = `E|TESTCOUNT|${at0.id.toString(36)}|0|s`;
		const r = await press(say, ["hello"]);
		expect(r.responses.map((x) => x.kind)).toEqual(["reply"]);
		expect((await press(customIdOf(created))).responses[0]!.kind).toBe(
			"update",
		);
	});

	it("a render that fails after the update stores nothing", async () => {
		// renders fine at 0; from 1 on, a custom_id is too long for Discord
		const fragile = element<{ count: number }, string>({
			kind: "FRAGILE",
			encode: (m) => [m],
			decode: ([m]) => m,
			render: (s) => ({
				rows: [
					[
						button({
							label: "+",
							on: s.count ? "x".repeat(100) : "a",
						}),
					],
				],
			}),
			update: (s) => ({ state: { count: s.count + 1 } }),
		});
		const elements = await memoryElements();
		const ctx = testCtx({ elements });
		const id = customIdOf(await fragile.create(ctx, { count: 0 }));
		await expect(
			pressElement(fragile, parseCustomId(id)!, [], ctx, {
				ownerIds: [],
			}),
		).rejects.toThrow(/longer than 100/);
		// still at stage 0: the buttons on screen keep working
		expect(await elements.load(parseCustomId(id)!.id)).toMatchObject({
			stage: 0,
			state: { count: 0 },
		});
	});

	it("two presses at once: only one applies, the other redraws", async () => {
		const { created, press, elements } = await setup();
		const id = customIdOf(created);
		const results = await Promise.all([press(id), press(id)]);
		expect(results.map((r) => r.stale)).toEqual([undefined, "redrawn"]);
		expect(results.map((r) => r.responses[0]!.kind)).toEqual([
			"update",
			"update",
		]);
		expect((await elements.load(parseCustomId(id)!.id))!.state).toEqual({
			count: 1,
		});
	});

	it("the loser of the stored stage check (another process) redraws what the winner stored", async () => {
		const { created, elements } = await setup();
		const id = customIdOf(created);
		const { id: row } = parseCustomId(id)!;
		// another process stores stage 1 between this press's read and its write
		const racing = Object.assign(
			Object.create(elements) as typeof elements,
			{
				async advance(...args: Parameters<typeof elements.advance>) {
					await elements.advance(row, 0, { count: 10 }, 0);
					return await elements.advance(...args);
				},
			},
		);
		const r = await pressElement(
			counter,
			parseCustomId(id)!,
			[],
			testCtx({ elements: racing }),
			{
				ownerIds: [],
				message: { layout: false },
			},
		);
		expect(r.stale).toBe("redrawn");
		const u = r.responses[0]!;
		if (u.kind !== "update") throw new Error(u.kind);
		expect(u.message.rows![0]![0]).toMatchObject({ label: "10" });
		expect((await elements.load(row))!.state).toEqual({ count: 10 });
	});

	it("the stored stage check holds across processes", async () => {
		const { created, elements } = await setup();
		const { id } = parseCustomId(customIdOf(created))!;
		// two processes read stage 0; the second write loses
		expect(await elements.advance(id, 0, { count: 1 }, 0)).toBe(true);
		expect(await elements.advance(id, 0, { count: 5 }, 0)).toBe(false);
		expect(await elements.load(id)).toEqual({
			kind: "TESTCOUNT",
			stage: 1,
			state: { count: 1 },
		});
	});

	it("every press keeps the row alive (last_used), a stale one too", async () => {
		const { knex, elements } = await memoryDb();
		const ctx = testCtx({ elements, now: 99 });
		const created = await counter.create(testCtx({ elements, now: 5 }), {
			count: 0,
		});
		const { id } = parseCustomId(customIdOf(created))!;
		const say = `E|TESTCOUNT|${id.toString(36)}|0|s`;
		await pressElement(counter, parseCustomId(say)!, ["x"], ctx, {
			ownerIds: [],
		});
		const lastUsed = async () => {
			const row: { last_used: number } = await knex("elements")
				.where({ id })
				.first();
			return Number(row.last_used);
		};
		expect(await lastUsed()).toBe(99);
		// a press on an older render, which is no longer active, too
		const stale = `E|TESTCOUNT|${id.toString(36)}|7|a,1`;
		await pressElement(
			counter,
			parseCustomId(stale)!,
			[],
			testCtx({ elements, now: 150 }),
			{ ownerIds: [] },
		);
		expect(await lastUsed()).toBe(150);
	});
});

describe("creating", () => {
	it("`first`: another first message whose buttons are the new element's", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements });
		const r = await counter.create(
			ctx,
			{ count: 7 },
			{
				visibility: "private",
				first: (s) => ({
					text: undefined,
					rows: [
						[
							button({
								label: `open ${s.count}`,
								on: { t: "add", n: 2 },
							}),
						],
					],
				}),
			},
		);
		expect(r).toMatchObject({ kind: "reply", visibility: "private" });
		const id = customIdOf(r);
		expect(id).toMatch(/^E\|TESTCOUNT\|[0-9a-z]+\|0\|a,2$/);
		const pressed = await pressElement(
			counter,
			parseCustomId(id)!,
			[],
			ctx,
			{
				ownerIds: [],
			},
		);
		const rendered = pressed.responses[0]!;
		if (rendered.kind !== "update") throw new Error(rendered.kind);
		expect(rendered.message.rows![0]![0]).toMatchObject({ label: "9" });
	});

	it("post: a plain message in the ctx's channel or another", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements, channelId: "77" });
		expect(await counter.post(ctx, { count: 1 })).toEqual({ id: "1" });
		await counter.post(ctx, { count: 2 }, asChannelId("88"));
		expect(ctx.sent.map((s) => s.channelId)).toEqual(["77", "88"]);
		const b = ctx.sent[0]!.msg.rows![0]![0];
		expect(b).toMatchObject({ label: "1" });
		if (!("customId" in b)) throw new Error("no custom_id");
		const at = parseCustomId(b.customId)!;
		expect(at.stage).toBe(0);
		expect(await elements.load(at.id)).toMatchObject({
			kind: "TESTCOUNT",
			state: { count: 1 },
		});
	});
});

describe("an element changed from elsewhere", () => {
	it("viewAt renders a stored row with its custom_ids, at its stage", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements });
		const id = await elements.insert("TESTCOUNT", { count: 1 }, 0);
		expect(await elements.advance(id, 0, { count: 5 }, 0)).toBe(true);
		const view = counter.viewAt(ctx, { id, stage: 1, state: { count: 5 } });
		const b = view.rows![0]![0];
		expect(b).toMatchObject({ label: "5" });
		if (!("customId" in b)) throw new Error("no custom_id");
		expect(parseCustomId(b.customId)).toMatchObject({ id, stage: 1 });
	});

	it("a press on an older render shows the current state, and its buttons work again", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements, now: 1000 });
		const id = await elements.insert("TESTCOUNT", { count: 1 }, 0);
		// changed from elsewhere; the message still shows stage 0
		expect(await elements.advance(id, 0, { count: 5 }, 0)).toBe(true);
		const press = (stage: number, inputs: string[] = []) =>
			pressElement(
				counter,
				{ id, stage, parts: inputs.length ? ["s"] : ["a", "1"] },
				inputs,
				ctx,
				{ ownerIds: [], message: { layout: false } },
			);
		const { responses } = await press(0);
		expect(responses).toHaveLength(1);
		const r = responses[0]!;
		if (r.kind !== "update") throw new Error(r.kind);
		expect(r.message.rows![0]![0]).toMatchObject({ label: "5" });
		expect(parseCustomId(customIdOf(r))).toMatchObject({ id, stage: 1 });
		// nothing changed: the press only redrew the message
		expect((await elements.load(id))!.stage).toBe(1);
		// a select's or a modal's submit from an older render redraws too, ignoring its values
		expect(await press(0, ["x"])).toMatchObject({
			stale: "redrawn",
			responses: [{ kind: "update" }],
		});
		// its buttons work again
		const next = await press(1);
		expect(next.responses[0]).toMatchObject({ kind: "update" });
		expect((await elements.load(id))!.stage).toBe(2);
	});
});

describe("an unfinished form", () => {
	type FormMsg = { t: "open" } | { t: "save" };
	const named = element<{ name: string }, FormMsg>({
		kind: "TESTFORM",
		encode: (m) => [m.t],
		decode: ([t]) =>
			t === "open"
				? { t: "open" }
				: t === "save"
					? { t: "save" }
					: undefined,
		render: (s) => ({
			text: undefined,
			rows: [[button({ label: s.name, on: { t: "open" } })]],
		}),
		update(s, m, ctx) {
			if (m.t === "open")
				return {
					modal: modal<FormMsg>({
						title: "Name",
						items: [
							labelled({
								label: "Name",
								key: "name",
								input: textInput({ value: s.name }),
							}),
						],
						on: { t: "save" },
					}),
				};
			const name = ctx.input!.text("name");
			return name.length > 3
				? { response: reply("Too long", { tone: "warning" }) }
				: { state: { name } };
		},
	});
	const submitted = (ctx: Ctx, name: string): Ctx => ({
		...ctx,
		input: new Input({
			fields: new Map([["name", { kind: "text", value: name }]]),
		}),
	});

	it("a refused submit keeps what was typed, and Keep editing opens it again", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements, now: 1000 });
		const created = await named.create(ctx, { name: "ab" });
		const press = async (id: string, c: Ctx = ctx) =>
			(
				await pressElement(named, parseCustomId(id)!, [], c, {
					ownerIds: [],
					message: { layout: false },
				})
			).responses[0]!;
		const opened = await press(customIdOf(created));
		if (opened.kind !== "modal") throw new Error(opened.kind);
		// the form's custom_id carries the message that opened it
		expect(opened.modal.customId).toMatch(/\|save,~~o,open$/);
		const refused = await press(
			opened.modal.customId,
			submitted(ctx, "abcdef"),
		);
		expect(refused).toMatchObject({ kind: "reply", tone: "warning" });
		const keep = customIdOf(refused);
		expect(keep).toMatch(/\|~~d,\w+$/);
		const again = await press(keep);
		if (again.kind !== "modal") throw new Error(again.kind);
		expect(again.modal.items[0]).toMatchObject({
			input: { value: "abcdef" },
		});
		// only who typed it can open it
		const other = await press(keep, testCtx({ elements, userId: "other" }));
		expect(other.kind).toBe("error");
		// a submit that is saved gets no button
		const saved = await press(again.modal.customId, submitted(ctx, "abc"));
		expect(saved.kind).toBe("update");
	});

	it("a stored draft that doesn't fit is an old form", async () => {
		const { knex, elements } = await memoryDb();
		const ctx = testCtx({ elements, now: 1000 });
		const created = await named.create(ctx, { name: "ab" });
		const press = async (id: string, c: Ctx = ctx) =>
			(
				await pressElement(named, parseCustomId(id)!, [], c, {
					ownerIds: [],
					message: { layout: false },
				})
			).responses[0]!;
		const opened = await press(customIdOf(created));
		if (opened.kind !== "modal") throw new Error(opened.kind);
		const refused = await press(
			opened.modal.customId,
			submitted(ctx, "abcdef"),
		);
		const keep = customIdOf(refused);
		// the right element and user, but its values aren't a list of fields
		const row = await knex("elements").where({ kind: "DRAFT" }).first();
		const stored = JSON.parse(row.state) as object;
		await knex("elements")
			.where({ kind: "DRAFT" })
			.update({ state: JSON.stringify({ ...stored, values: 5 }) });
		const again = await press(keep);
		expect(again.kind).toBe("error");
	});

	it("keepDraft: false opts out", async () => {
		const elements = await memoryElements();
		const ctx = testCtx({ elements, now: 1000 });
		const plain = element<{ name: string }, FormMsg>({
			...named,
			kind: "TESTFORM2",
			update(s, m, c) {
				const r = named.update(s, m, c) as Update<
					{ name: string },
					FormMsg
				>;
				return "modal" in r
					? { modal: { ...r.modal, keepDraft: false } }
					: r;
			},
		});
		const created = await plain.create(ctx, { name: "ab" });
		const press = async (id: string, c: Ctx = ctx) =>
			(
				await pressElement(plain, parseCustomId(id)!, [], c, {
					ownerIds: [],
					message: { layout: false },
				})
			).responses[0]!;
		const opened = await press(customIdOf(created));
		if (opened.kind !== "modal") throw new Error(opened.kind);
		expect(opened.modal.customId).not.toMatch(/~~o/);
		const refused = await press(
			opened.modal.customId,
			submitted(ctx, "abcdef"),
		);
		expect(refused).toMatchObject({ kind: "reply", tone: "warning" });
		expect(
			refused.kind === "reply" && "rows" in refused.message
				? refused.message.rows
				: undefined,
		).toBeUndefined();
	});
});
