// src/bot/framework/args/ and duration.ts: text parsing, slash values and duration
// suggestions.

import { describe, expect, it } from "vitest";
import { arg } from "../../../../src/bot/framework/args";
import {
	ArgError,
	resolveArgs,
	type Arg,
} from "../../../../src/bot/framework/args/core";
import {
	durationFromSlash,
	durationFromText,
} from "../../../../src/bot/framework/duration";
import { fakeGuildState, testCtx } from "../../helpers/test-ctx";
import {
	asChannelId,
	asGuildId,
	asMessageId,
	asUserId,
} from "../../helpers/ids";
import { guildPayload, role } from "../../helpers/guild-payload";

const guilds = fakeGuildState("100", [
	guildPayload({
		id: "1",
		ownerId: "9",
		roles: [
			role("1", "@everyone", 0, 0n),
			role("11111111111111111", "Mods", 1, 0n),
			role("22222222222222222", "Twins", 2, 0n, true),
			role("33333333333333333", "twins", 3, 0n),
		],
		channels: [
			{ id: "20000000000000001", name: "general" },
			{ id: "20000000000000002", name: "voice", type: 2 },
			{
				id: "20000000000000003",
				name: "thread",
				type: 11,
				parent_id: "20000000000000001",
			},
		],
		emojis: ["44444444444444444"],
	}),
	guildPayload({
		id: "2",
		ownerId: "9",
		roles: [role("2", "@everyone", 0, 0n)],
		channels: [{ id: "20000000000000009", name: "elsewhere" }],
		emojis: ["55555555555555555"],
	}),
]);
const scope = { guildId: asGuildId("1"), guilds };
const text = <T>(a: Arg<T>, input: string) => a.fromText(input, scope);

/** An argument error's docs page, or the reason it gives in words when it names no page. */
const page = (r: unknown) => (r instanceof ArgError ? (r.page ?? r.reason) : r);

describe("text arguments", () => {
	it("channel: the first id in the text, of this guild, not a thread", () => {
		const channel = arg.channel({ description: "" });
		expect(text(channel, "<#20000000000000001> rest")).toEqual({
			value: { id: "20000000000000001", type: 0, name: "general" },
			rest: "rest",
		});
		expect(page(text(channel, ""))).toBe("/arg/channel/not-found");
		expect(page(text(channel, "#general"))).toBe("/arg/channel/not-found");
		expect(page(text(channel, "<#20000000000000009>"))).toBe(
			"/arg/channel/not-found",
		);
		expect(page(text(channel, "<#20000000000000003>"))).toBe(
			"/arg/channel/thread-not-allowed",
		);
		const textOnly = arg.channel({ description: "", types: [0] });
		expect(page(text(textOnly, "20000000000000002"))).toBe(
			"/arg/channel/not-found",
		);
	});

	it("role: by id or exact name (any case, optional @), taking the rest of the text", () => {
		const r = arg.role({ description: "" });
		expect(text(r, "<@&11111111111111111>")).toEqual({
			value: { id: "11111111111111111", name: "Mods" },
			rest: "",
		});
		expect(text(r, " @mods ")).toEqual({
			value: { id: "11111111111111111", name: "Mods" },
			rest: "",
		});
		expect(page(text(r, "mod"))).toBe("/arg/role/not-found");
		const twins = text(r, "twins");
		expect(twins).toBeInstanceOf(ArgError);
		expect((twins as ArgError).page).toBe("/arg/role/multiple-found");
		expect((twins as ArgError).details).toBe(
			"There are 2 roles named twins. Either rename the others or use a Role ID.\n> @Twins (`22222222222222222`), <@&33333333333333333> (`33333333333333333`)",
		);
	});

	it("role with fuzzy, over many names: exact names win, then the nearest match from the start of the name", () => {
		const names = [
			"Gold Pot",
			"Golden",
			"Moderator",
			"Mod",
			"Verified",
			"Unverified",
			"sub-10",
			"sub-15",
			"Administrator",
			"Event Pings",
			"Supporters of the Very Long Role Name Club",
		];
		const idOf = (i: number) => `5${String(i).padStart(16, "0")}`;
		const manyGuilds = fakeGuildState("100", [
			guildPayload({
				id: "4",
				ownerId: "9",
				roles: [
					role("4", "@everyone", 0, 0n),
					// each one above the one before
					...names.map((name, i) => role(idOf(i), name, i + 1, 0n)),
				],
				channels: [],
			}),
		]);
		const r = arg.role({ description: "", fuzzy: true });
		const nameOf = (id: string) => names[Number(id.slice(1))] ?? id;
		const results = [
			"mod",
			"@golden",
			"moderater",
			"modrator",
			"gold",
			"verif",
			"unverifed",
			"sub10",
			"sub-1",
			"admin",
			"admn",
			"pings",
			"evnt",
			"xyz",
			"an extremely long role name over thirty-two characters",
			"very long role",
			"supporters of the very long role name clob",
			// 32+ characters, not from the start
			"ers of the very long role name club",
		].map((query) => {
			const found = r.fromText(query, {
				guildId: asGuildId("4"),
				guilds: manyGuilds,
			});
			if (!(found instanceof ArgError))
				return `${query} → ${found.value.name}`;
			if (found.page === "/arg/role/not-found")
				return `${query} → not found`;
			const ids = [...(found.details ?? "").matchAll(/`(\d+)`/g)];
			return `${query} → several: ${ids.map((m) => nameOf(m[1]!)).join(", ")}`;
		});
		expect(results).toEqual([
			"mod → Mod",
			"@golden → Golden",
			"moderater → Moderator",
			"modrator → Moderator",
			"gold → several: Golden, Gold Pot",
			"verif → several: Unverified, Verified",
			"unverifed → Unverified",
			"sub10 → sub-10",
			"sub-1 → several: sub-15, sub-10",
			"admin → Administrator",
			"admn → not found",
			"pings → Event Pings",
			"evnt → not found",
			"xyz → not found",
			"an extremely long role name over thirty-two characters → not found",
			"very long role → Supporters of the Very Long Role Name Club",
			"supporters of the very long role name clob → Supporters of the Very Long Role Name Club",
			"ers of the very long role name club → Supporters of the Very Long Role Name Club",
		]);
	});

	it("role with fuzzy: a name that matches no role exactly is looked up by similar names, highest role first", () => {
		const fuzzyGuilds = fakeGuildState("100", [
			guildPayload({
				id: "3",
				ownerId: "9",
				roles: [
					role("3", "@everyone", 0, 0n),
					role("44444444444444441", "Gold Pot", 1, 0n, true),
					role("44444444444444442", "Golden", 2, 0n, true),
					role("44444444444444443", "Moderator", 3, 0n, true),
					role("44444444444444444", "Mod", 3, 0n, true),
				],
				channels: [],
			}),
		]);
		const r = arg.role({ description: "", fuzzy: true });
		const at = (input: string) =>
			r.fromText(input, { guildId: asGuildId("3"), guilds: fuzzyGuilds });
		// an exact name still wins
		expect(at("mod")).toEqual({
			value: { id: "44444444444444444", name: "Mod" },
			rest: "",
		});
		expect(at("moderater")).toEqual({
			value: { id: "44444444444444443", name: "Moderator" },
			rest: "",
		});
		const gold = at("gold");
		expect((gold as ArgError).page).toBe("/arg/role/multiple-found");
		expect((gold as ArgError).details).toBe(
			"There are 2 roles with names similar to gold. Either be more specific or use a Role ID.\n> @Golden (`44444444444444442`), @Gold Pot (`44444444444444441`)",
		);
		expect(page(at("xyz"))).toBe("/arg/role/not-found");
		// without fuzzy, only exact names
		expect(
			page(
				arg.role({ description: "" }).fromText("moderater", {
					guildId: asGuildId("3"),
					guilds: fuzzyGuilds,
				}),
			),
		).toBe("/arg/role/not-found");
	});

	it("roles: every role with the name, or one by id", () => {
		const r = arg.roles({ description: "" });
		expect(text(r, "twins")).toEqual({
			value: [
				{ id: "22222222222222222", name: "Twins" },
				{ id: "33333333333333333", name: "twins" },
			],
			rest: "",
		});
		expect(text(r, "<@&33333333333333333>")).toEqual({
			value: [{ id: "33333333333333333", name: "twins" }],
			rest: "",
		});
		expect(page(text(r, "twin"))).toBe("/arg/role/not-found");
		expect(page(text(r, ""))).toBe("/arg/role/not-found");
		// fuzzy: every similar name
		expect(
			text(arg.roles({ description: "", fuzzy: true }), "twin"),
		).toEqual({
			value: [
				{ id: "33333333333333333", name: "twins" },
				{ id: "22222222222222222", name: "Twins" },
			],
			rest: "",
		});
		expect(
			r.fromSlash(
				{ name: "role", type: 8, value: "11111111111111111" },
				{
					roles: {
						"11111111111111111": {
							id: "11111111111111111",
							name: "Mods",
						},
					},
				} as never,
				scope,
			),
		).toEqual([{ id: "11111111111111111", name: "Mods" }]);
	});

	it("oneOf noSpace: the value may run into the next argument", () => {
		const o = arg.oneOf({
			description: "",
			values: { "<": "<", ">": ">" },
			noSpace: true,
		});
		expect(text(o, " <10m @role")).toEqual({
			value: "<",
			rest: "10m @role",
		});
		expect(text(o, "> 5m")).toEqual({ value: ">", rest: "5m" });
		const bad = text(o, "10m");
		expect((bad as ArgError).page).toBe("/arg/enum/not-found");
		expect((bad as ArgError).details).toBe("Expected \\< | \\>");
	});

	it("before: the argument up to a separator, the rest after it", () => {
		const b = arg.before("->", arg.role({ description: "" }), {
			page: "/help/x",
		});
		expect(text(b, "Mods -> Twins")).toEqual({
			value: { id: "11111111111111111", name: "Mods" },
			rest: "Twins",
		});
		expect((text(b, "Mods Twins") as ArgError).page).toBe("/help/x");
		expect((text(b, "Nobody -> Mods") as ArgError).page).toBe(
			"/arg/role/not-found",
		);
		// a word after an argument that doesn't take the rest
		const w = arg.before("->", arg.word({ description: "" }), {
			page: "/help/x",
		});
		expect((text(w, "a b -> c") as ArgError).page).toBe("/help/x");
		expect(text(w, "a->c")).toEqual({ value: "a", rest: "c" });
	});

	it("oneOf: one of the values in any case, then the rest", () => {
		const o = arg.oneOf({
			description: "",
			values: { always: "Everyone", never: "Hidden" },
		});
		expect(text(o, "NEVER more")).toEqual({ value: "never", rest: "more" });
		const bad = text(o, "sometimes");
		expect((bad as ArgError).page).toBe("/arg/enum/not-found");
		expect((bad as ArgError).details).toBe(
			"Expected always | never, got sometimes",
		);
		expect((text(o, "") as ArgError).details).toBe(
			"Expected always | never",
		);
		expect(o.option()).toEqual({
			type: 3,
			description: "",
			required: true,
			choices: [
				{ name: "Everyone", value: "always" },
				{ name: "Hidden", value: "never" },
			],
		});
		expect(
			o.fromSlash(
				{ type: 3, name: "to", value: "always" },
				undefined,
				scope,
			),
		).toBe("always");
		expect(
			page(
				o.fromSlash(
					{ type: 3, name: "to", value: "x" },
					undefined,
					scope,
				),
			),
		).toBe("/arg/enum/not-found");
	});

	it("tagged: a keyword in any case, then the argument it selects", () => {
		const t = arg.tagged({
			description: "",
			kinds: {
				channel: arg.channel({ description: "" }),
				prefix: arg.words({ description: "" }),
			},
		});
		expect(text(t, "Channel <#20000000000000001> rest")).toEqual({
			value: {
				tag: "channel",
				value: { id: "20000000000000001", type: 0, name: "general" },
			},
			rest: "rest",
		});
		expect(text(t, "prefix !! two")).toEqual({
			value: { tag: "prefix", value: "!! two" },
			rest: "",
		});
		// the keyword's errors are oneOf's, the argument's its own
		expect((text(t, "user x") as ArgError).details).toBe(
			"Expected channel | prefix, got user",
		);
		expect(page(text(t, "channel nowhere"))).toBe("/arg/channel/not-found");
		expect(t.inGuild).toBe(true);
		expect(
			page(
				t.fromSlash(
					{ type: 3, name: "t", value: "x" },
					undefined,
					scope,
				),
			),
		).toBe("/arg/tagged/not-found");
	});

	it("user and channel: the id must be in the first word", () => {
		// a word before it isn't skipped: the argument is missing
		expect(
			page(
				text(
					arg.user({ description: "" }),
					"oops <@12345678901234567> x",
				),
			),
		).toBe("/arg/user/not-found");
		expect(
			page(
				text(
					arg.channel({ description: "" }),
					"oops <#20000000000000001> x",
				),
			),
		).toBe("/arg/channel/not-found");
		expect(
			text(arg.user({ description: "" }), "  12345678901234567  x"),
		).toEqual({ value: { id: "12345678901234567" }, rest: "x" });
	});

	it("user: the first id; word; words; optional", () => {
		expect(
			text(arg.user({ description: "" }), "<@!12345678901234567> x"),
		).toEqual({ value: { id: "12345678901234567" }, rest: "x" });
		expect(page(text(arg.user({ description: "" }), "someone"))).toBe(
			"/arg/user/not-found",
		);
		expect(text(arg.word({ description: "" }), "one  two three")).toEqual({
			value: "one",
			rest: "two three",
		});
		expect(page(text(arg.word({ description: "" }), ""))).toBe(
			"/arg/word/not-found",
		);
		expect(text(arg.words({ description: "" }), "  all of it ")).toEqual({
			value: "all of it",
			rest: "",
		});
		const opt = arg.optional(arg.word({ description: "" }));
		expect(text(opt, " ")).toEqual({ value: undefined, rest: "" });
		expect(text(opt, "w")).toEqual({ value: "w", rest: "" });
		expect(opt.option().required).toBe(false);
	});

	it("number: any number in text; an integer or number option", () => {
		const n = arg.number({ description: "how many", integer: true });
		expect(text(n, "1.5 x")).toEqual({ value: 1.5, rest: "x" });
		expect(text(n, "-3")).toEqual({ value: -3, rest: "" });
		expect(text(n, "1e2")).toEqual({ value: 100, rest: "" });
		expect(page(text(n, "many"))).toBe("/arg/number/not-found");
		expect(page(text(n, ""))).toBe("/arg/number/not-found");
		expect(n.option()).toEqual({
			type: 4,
			description: "how many",
			required: true,
		});
		expect(arg.number({ description: "" }).option().type).toBe(10);
		expect(
			n.fromSlash({ type: 4, name: "n", value: 7 }, undefined, scope),
		).toBe(7);
		expect(page(n.fromSlash(undefined, undefined, scope))).toBe(
			"/arg/number/not-found",
		);
	});

	it("emoji: the first id in the text, an emoji of this guild", () => {
		const e = arg.emoji({ description: "" });
		expect(text(e, "<:pog:44444444444444444> @vip")).toEqual({
			value: { id: "44444444444444444" },
			rest: "@vip",
		});
		expect(text(e, "<a:pog:44444444444444444>")).toEqual({
			value: { id: "44444444444444444" },
			rest: "",
		});
		expect(page(text(e, ":pog:"))).toBe("/arg/emoji/not-found");
		expect(page(text(e, "<:x:55555555555555555>"))).toBe(
			"/arg/emoji/not-found",
		);
		expect(
			e.fromSlash(
				{ type: 3, name: "e", value: "<:pog:44444444444444444>" },
				undefined,
				scope,
			),
		).toEqual({ id: "44444444444444444" });
		expect(e.inGuild).toBe(true);
	});

	it("duration: autocomplete: false registers the option without suggestions", () => {
		const quiet = arg.duration({ description: "d", autocomplete: false });
		expect(quiet.option()).toMatchObject({ autocomplete: false });
		expect(quiet.autocomplete).toBeUndefined();
		expect(text(quiet, "5s rest")).toEqual({ value: 5000, rest: "rest" });
		expect(arg.duration({ description: "d" }).option()).toMatchObject({
			autocomplete: true,
		});
	});

	it("refine: parses the inner argument's value further, on both surfaces", () => {
		const leadingNumber = arg.refine(arg.word({ description: "" }), {
			parse: (w) => (/^[0-9]+/.exec(w) ? parseInt(w, 10) : undefined),
			error: "no number",
		});
		expect(text(leadingNumber, "12abc rest")).toEqual({
			value: 12,
			rest: "rest",
		});
		const bad = text(leadingNumber, "abc");
		expect(bad).toBeInstanceOf(ArgError);
		expect((bad as ArgError).message).toBe("no number");
		expect(page(text(leadingNumber, ""))).toBe("/arg/word/not-found");
		const slash = (value: string) =>
			leadingNumber.fromSlash(
				{ type: 3, name: "n", value },
				undefined,
				scope,
			);
		expect(slash("3 - a rule")).toBe(3);
		expect((slash("a rule") as ArgError).message).toBe("no number");
		expect(leadingNumber.option()).toEqual(
			arg.word({ description: "" }).option(),
		);
		const withPage = arg.refine(arg.word({ description: "" }), {
			parse: () => undefined,
			error: "no number",
			page: "/arg/number/not-found",
		});
		expect(page(text(withPage, "abc"))).toBe("/arg/number/not-found");
		expect(page(text(withPage, ""))).toBe("/arg/number/not-found");
	});
});

describe("backtick", () => {
	const b = arg.backtick({ description: "" });

	it("text: backticked text with something after it, else one word", () => {
		expect(text(b, "`Hello World ` hi there")).toEqual({
			value: "Hello World",
			rest: "hi there",
		});
		expect(text(b, "faq read the faq")).toEqual({
			value: "faq",
			rest: "read the faq",
		});
		// nothing after the backticks, or a newline after them: the first word
		expect(text(b, "`faq`")).toEqual({ value: "`faq`", rest: "" });
		expect(text(b, "`my cmd`\nhi")).toEqual({
			value: "`my",
			rest: "cmd`\nhi",
		});
		expect(page(text(b, "  "))).toBe("/arg/backtick/not-found");
		expect(page(text(b, "`he*llo` hi"))).toBe("/arg/backtick/unsafe");
	});

	it("slash: the option as typed, not trimmed; empty is missing", () => {
		const opt = (value: string) => ({ name: "n", type: 3, value });
		expect(b.fromSlash(opt(" `A b` "), undefined, scope)).toBe(" `A b` ");
		expect(page(b.fromSlash(opt(" "), undefined, scope))).toBe(
			"/arg/backtick/not-found",
		);
	});
});

describe("durations", () => {
	it.each([
		["1h", 3600000, ""],
		["1h 30min do it", 5400000, "do it"],
		["2 days, 3 hours, thing", 183600000, "thing"],
		["1.5s", 1500, ""],
		["5 secs", 5000, ""],
		["2 days 3", 172800000, "3"],
	])("text %j", (input, ms, rest) => {
		expect(durationFromText(input)).toEqual({ ms, rest });
	});

	it.each([
		["", "not-found"],
		["soon", "not-found"],
		["5", "bad-unit"],
		["5 parsecs", "bad-unit"],
		["-5min", "in-the-past"],
	])("text %j fails: %s", (input, error) => {
		expect(durationFromText(input)).toEqual({ error });
	});

	it('text "2 days 3 things": the duration ends before "3 things"', () => {
		expect(durationFromText("2 days 3 things")).toEqual({
			ms: 172800000,
			rest: "3 things",
		});
	});

	it('slash suggestions for "1h 2" keep the "1h"', () => {
		expect(durationFromSlash("1h 2")).toEqual({
			suggestions: ["1h ", "1h 2sec", "1h 2min", "1h 2hr"],
			error: "bad-unit",
		});
		expect(durationFromSlash("1h 2 parsecs").suggestions).toEqual([
			"1h ",
			"1h 2 sec",
			"1h 2 min",
			"1h 2 hr",
		]);
	});

	it("slash: the whole value, with suggestions while typing", () => {
		expect(durationFromSlash("")).toEqual({
			suggestions: ["10sec", "3min", "2hr"],
			error: "not-found",
		});
		expect(durationFromSlash("5")).toEqual({
			suggestions: ["", "5sec", "5min", "5hr"],
			error: "bad-unit",
		});
		expect(durationFromSlash("3 parsecs")).toMatchObject({
			error: "bad-unit",
		});
		expect(durationFromSlash("1h x")).toEqual({
			// suggestions keep the space typed after "1h"
			suggestions: ["1h ", "1h  10sec", "1h  3min", "1h  2hr"],
			error: "not-found",
		});
		expect(durationFromSlash("1h 30min")).toEqual({
			ms: 5400000,
			suggestions: [
				"1h 30min",
				"1h 30min 10sec",
				"1h 30min 3min",
				"1h 30min 2hr",
			],
		});
		expect(durationFromSlash("-1h")).toMatchObject({
			error: "in-the-past",
		});
	});

	it("an argument error's page: what the member reads", () => {
		const duration = arg.duration({ description: "" });
		const slashPage = (value: string) =>
			(
				duration.fromSlash(
					{ name: "d", type: 3, value },
					undefined,
					scope,
				) as ArgError
			).page;
		const textPage = (typed: string) =>
			(duration.fromText(typed, scope) as ArgError).page;
		expect(textPage("soon")).toBe("/arg/duration/not-found");
		expect(textPage("5 parsecs")).toBe("/arg/duration/bad-unit");
		expect(textPage("-5min")).toBe("/arg/duration/in-the-past");
		expect(slashPage("")).toBe("/arg/duration/not-found");
		expect(slashPage("5 parsecs")).toBe("/arg/duration/bad-unit");
		expect(slashPage("5")).toBe("/arg/duration/bad-unit");
		expect(slashPage("-1h")).toBe("/arg/duration/in-the-past");
	});
});

describe("message links", () => {
	const message = arg.message({ description: "" });
	// ids in links have at least 5 digits
	const G = asGuildId("10000000000000001");
	const linkGuilds = fakeGuildState("100", [
		guildPayload({
			id: G,
			ownerId: "9",
			roles: [role(G, "@everyone", 0, 0n)],
			channels: [{ id: "20000000000000001", name: "general" }],
		}),
	]);
	const here = { guildId: G, guilds: linkGuilds };
	const link = (g: string, c: string, m: string) =>
		`https://discord.com/channels/${g}/${c}/${m}`;

	it("parse to a channel and message of this guild", () => {
		expect(
			message.fromText(
				link(G, "20000000000000001", "30000000000000001") + " rest",
				here,
			),
		).toEqual({
			value: {
				channelId: "20000000000000001",
				messageId: "30000000000000001",
			},
			rest: "rest",
		});
		expect(page(message.fromText("", here))).toBe("/arg/message/not-found");
		expect(page(message.fromText("nonsense", here))).toBe(
			"/arg/message/not-found",
		);
		expect(
			page(
				message.fromText(
					link("20000000000000002", "20000000000000009", "3"),
					here,
				),
			),
		).toBe("/arg/message/not-found"); // "3" is too short for an id
		expect(
			page(
				message.fromText(
					link(
						"20000000000000002",
						"20000000000000009",
						"30000000000000001",
					),
					here,
				),
			),
		).toBe("/arg/message/different-server");
		// in a DM there's no server it could be on
		expect(
			page(
				message.fromText(
					link(G, "20000000000000001", "30000000000000001"),
					{ guildId: undefined, guilds: linkGuilds },
				),
			),
		).toBe("/arg/message/different-server");
		expect(
			page(
				message.fromSlash(
					{
						type: 3,
						name: "m",
						value: link(
							G,
							"29999999999999999",
							"30000000000000001",
						),
					},
					undefined,
					here,
				),
			),
		).toBe(
			"I could not find the channel <#29999999999999999>. Maybe I don't have permission to view it?",
		);
	});

	it("resolve to the message, fetched; a message the bot can't fetch is an argument error", async () => {
		const found = {
			id: asMessageId("30000000000000001"),
			channelId: asChannelId("20000000000000001"),
			authorId: asUserId("9"),
			content: "hi",
		};
		const ctx = testCtx({ fetchable: [found] });
		const parsed = {
			m: {
				channelId: "20000000000000001",
				messageId: "30000000000000001",
			},
			n: undefined,
			w: "word",
		};
		const args = {
			m: message,
			n: arg.optional(message),
			w: arg.word({ description: "" }),
		};
		expect(await resolveArgs(args, parsed, ctx)).toEqual({
			m: found,
			n: undefined,
			w: "word",
		});
		expect(
			page(
				await resolveArgs(
					args,
					{ ...parsed, n: { ...parsed.m, messageId: "4" } },
					ctx,
				),
			),
		).toBe(
			"I could not find the message you linked in <#20000000000000001>. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.",
		);
	});

	it("can't be tagged", () => {
		expect(() =>
			arg.tagged({
				description: "",
				kinds: {
					message: message as never,
					word: arg.word({ description: "" }),
				},
			}),
		).toThrow("tagged: message (message) resolves after parsing");
	});

	it("can't be refined", () => {
		expect(() =>
			arg.refine(message as never, { parse: () => 1, error: "" }),
		).toThrow("message resolves after parsing");
	});
});
