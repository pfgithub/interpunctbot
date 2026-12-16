// src/lib/text.ts: small text helpers shared by features.

import { describe, expect, it } from "vitest";
import { customEmojiId } from "../../../src/lib/emoji-markup";
import {
	capitalize,
	firstLine,
	humanList,
	ordinal,
	plural,
	sentence,
	stripMentions,
	truncate,
} from "../../../src/lib/text";

describe("humanList", () => {
	it("gives the empty text for no items", () => {
		expect(humanList([], "and")).toBe("");
		expect(humanList([], "or", "*Empty list oops*")).toBe(
			"*Empty list oops*",
		);
		expect(humanList(["a"], "and", "none")).toBe("a");
	});
	it("joins one, two, or three and more items", () => {
		expect(humanList(["a"], "and")).toBe("a");
		expect(humanList(["a", "b"], "or")).toBe("a or b");
		expect(humanList(["a", "b", "c"], "and")).toBe("a, b, and c");
	});
});

describe("ordinal", () => {
	it("adds st, nd, rd or th", () => {
		expect([1, 2, 3, 4, 10].map(ordinal)).toEqual([
			"1st",
			"2nd",
			"3rd",
			"4th",
			"10th",
		]);
	});
	it("uses th for 11 to 19, and the last digit after", () => {
		expect([11, 12, 13, 19, 21, 22, 23, 101].map(ordinal)).toEqual([
			"11th",
			"12th",
			"13th",
			"19th",
			"21st",
			"22nd",
			"23rd",
			"101st",
		]);
	});
	it("uses th for 111 to 113 (and 211…)", () => {
		expect([111, 112, 113, 211, 121].map(ordinal)).toEqual([
			"111th",
			"112th",
			"113th",
			"211th",
			"121st",
		]);
	});
});

describe("plural", () => {
	it("is the word for 1 and its plural otherwise", () => {
		expect(plural(1, "rule")).toBe("rule");
		expect(plural(0, "rule")).toBe("rules");
		expect(plural(2, "reply", "replies")).toBe("replies");
		expect(plural(1, "reply", "replies")).toBe("reply");
	});
});

describe("stripMentions", () => {
	it("removes @everyone, @here and user, role and channel mentions", () => {
		expect(
			stripMentions("hi @everyone and @here, <@1> <@!2> <@&3> in <#4>!"),
		).toBe("hi  and ,    in !");
	});
	it("removes a mention that removing another one forms", () => {
		expect(stripMentions("@@everyoneeveryone")).toBe("");
		expect(stripMentions("<<@1>@&2>")).toBe("");
	});
});

describe("truncate", () => {
	it("keeps text that fits, and cuts the rest to the length with an ellipsis", () => {
		expect(truncate("abc", 3)).toBe("abc");
		expect(truncate("abcd", 3)).toBe("ab…");
	});
});

describe("firstLine", () => {
	it("is the first line with text, cut with … past max", () => {
		expect(firstLine("\n  \nhello\nworld")).toBe("hello");
		expect(firstLine("abcdef", 4)).toBe("abc…");
		expect(firstLine("abcd", 4)).toBe("abcd");
		expect(firstLine(" \n ")).toBe("");
	});
});

describe("customEmojiId", () => {
	it("reads a custom emoji's id, animated too; nothing else", () => {
		expect(customEmojiId("<:wave:123>")).toBe("123");
		expect(customEmojiId("<a:spin:45>")).toBe("45");
		expect(customEmojiId("👋")).toBeUndefined();
		expect(customEmojiId("<:wave:123> hi")).toBeUndefined();
	});
});

describe("capitalize and sentence", () => {
	it("capitalizes the first character, after private-use characters", () => {
		expect(capitalize("messages from bots")).toBe("Messages from bots");
		expect(capitalize("`ip!help` lists them")).toBe("`ip!help` lists them");
		expect(capitalize("every message")).toBe("Every message");
	});
	it("ends a sentence once, with private-use characters not counting as its end", () => {
		expect(sentence("no number given")).toBe("No number given.");
		expect(sentence("Done!")).toBe("Done!");
		expect(sentence("flag, group.")).toBe("Flag, group.");
	});
});
