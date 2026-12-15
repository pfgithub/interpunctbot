// src/edge/payload-checks.ts: what the edge sends to Discord for a bot process's presence
// updates and member requests.
import { describe, expect, it } from "vitest";
import {
	checkMemberRequest,
	checkPresence,
} from "../../../src/edge/payload-checks";

/** the presence src/bot/events/activity.ts sends */
const botPresence = {
	activities: [
		{
			type: 3,
			name: "ip!help on 12 servers",
			url: "https://interpunct.info/",
		},
	],
	afk: false,
	since: null,
	status: "online",
};

describe("checkPresence", () => {
	it("passes the bot's presences on unchanged", () => {
		expect(checkPresence(botPresence)).toEqual({
			ok: true,
			value: botPresence,
		});
		const identify = {
			activities: [],
			afk: false,
			since: null,
			status: "idle",
		};
		expect(checkPresence(identify)).toEqual({ ok: true, value: identify });
	});

	it("sends only the fields Discord documents", () => {
		const r = checkPresence({
			...botPresence,
			extra: "x",
			activities: [{ ...botPresence.activities[0], buttons: ["x"] }],
		});
		expect(r).toEqual({ ok: true, value: botPresence });
	});

	it("refuses anything else", () => {
		for (const bad of [
			null,
			"online",
			{ ...botPresence, status: "away" },
			{ ...botPresence, afk: "no" },
			{ ...botPresence, since: -1 },
			{ ...botPresence, activities: "x" },
			{
				...botPresence,
				activities: [
					botPresence.activities[0],
					botPresence.activities[0],
				],
			},
			{
				...botPresence,
				activities: [{ type: 3, name: "x".repeat(129) }],
			},
			{ ...botPresence, activities: [{ type: 3, name: "" }] },
			{ ...botPresence, activities: [{ type: 99, name: "x" }] },
			{
				...botPresence,
				activities: [{ type: 1, name: "x", url: "http://example.com" }],
			},
		])
			expect(checkPresence(bad).ok, JSON.stringify(bad)).toBe(false);
	});
});

describe("checkMemberRequest", () => {
	it("passes a query or user ids", () => {
		expect(
			checkMemberRequest({
				guild_id: "1",
				query: "",
				limit: 0,
				extra: 1,
			}),
		).toEqual({ ok: true, value: { guild_id: "1", query: "", limit: 0 } });
		expect(
			checkMemberRequest({
				guild_id: "1",
				user_ids: ["2", "3"],
				presences: false,
			}),
		).toEqual({
			ok: true,
			value: { guild_id: "1", user_ids: ["2", "3"], presences: false },
		});
		expect(checkMemberRequest({ guild_id: "1", user_ids: "2" })).toEqual({
			ok: true,
			value: { guild_id: "1", user_ids: ["2"] },
		});
	});

	it("refuses anything else", () => {
		for (const bad of [
			null,
			{ query: "", limit: 0 },
			{ guild_id: "x", query: "", limit: 0 },
			{ guild_id: "1", query: "", limit: 101 },
			{ guild_id: "1", query: "a".repeat(101), limit: 1 },
			{ guild_id: "1" },
			{ guild_id: "1", user_ids: [] },
			{ guild_id: "1", user_ids: ["x"] },
			{ guild_id: "1", user_ids: ["2"], query: "" },
			{ guild_id: "1", query: "", limit: 0, nonce: "n".repeat(33) },
		])
			expect(checkMemberRequest(bad).ok, JSON.stringify(bad)).toBe(false);
	});
});
