// src/bot/framework/embed.ts and the other legacy message fields: embeds, uploads, polls,
// silent messages.

import { describe, expect, it } from "vitest";
import { embed, wireEmbeds } from "../../../../src/bot/framework/embed";
import {
	message,
	wireFiles,
	wireMessage,
} from "../../../../src/bot/framework/message";
import { markup, mention, raw } from "../../../../src/bot/framework/markup";

describe("embeds", () => {
	it("escape strings in markdown fields and keep Texts as they are", () => {
		const [e] = wireEmbeds([
			embed({
				title: "*a* title",
				description: raw("*kept*"),
				fields: [
					{ name: "n_1", value: markup`v ${"_x_"}`, inline: true },
					{ name: raw("**n2**"), value: "v2" },
				],
				footer: "1/3 *not markdown*",
				author: "some_name",
			}),
		]);
		expect(e).toEqual({
			title: "\\*a\\* title",
			description: "*kept*",
			footer: { text: "1/3 *not markdown*" },
			author: { name: "some_name" },
			fields: [
				{ name: "n\\_1", value: "v \\_x\\_", inline: true },
				{ name: "**n2**", value: "v2" },
			],
		});
	});

	it("send only the fields that are set, in Discord's names", () => {
		const [e] = wireEmbeds([
			embed({
				url: "https://example.com",
				timestamp: new Date(0),
				color: 0x2f3136,
				footer: { text: "f", iconUrl: "https://i/f.png" },
				image: "attachment://board.png",
				thumbnail: "https://i/t.png",
				author: {
					name: "a",
					url: "https://a",
					iconUrl: "https://i/a.png",
				},
			}),
		]);
		expect(e).toEqual({
			url: "https://example.com",
			timestamp: "1970-01-01T00:00:00.000Z",
			color: 0x2f3136,
			footer: { text: "f", icon_url: "https://i/f.png" },
			image: { url: "attachment://board.png" },
			thumbnail: { url: "https://i/t.png" },
			author: {
				name: "a",
				url: "https://a",
				icon_url: "https://i/a.png",
			},
		});
		expect(wireEmbeds([embed({})])).toEqual([{}]);
	});

	it("cut texts longer than Discord takes: they can quote what users wrote", () => {
		const [e] = wireEmbeds([
			embed({
				title: "x".repeat(257),
				description: "d".repeat(4097),
				author: "a".repeat(257),
			}),
		]);
		expect(e!.title).toBe("x".repeat(255) + "…");
		expect(e!.description).toBe("d".repeat(4095) + "…");
		expect(e!.author?.name).toBe("a".repeat(255) + "…");
		const [f] = wireEmbeds([
			embed({
				footer: "f".repeat(2049),
				fields: [{ name: "n".repeat(257), value: "v".repeat(1025) }],
			}),
		]);
		expect(f!.footer?.text).toBe("f".repeat(2047) + "…");
		expect(f!.fields).toEqual([
			{ name: "n".repeat(255) + "…", value: "v".repeat(1023) + "…" },
		]);
	});

	it("refuse what Discord would refuse", () => {
		expect(() =>
			wireEmbeds(Array.from({ length: 11 }, () => embed({}))),
		).toThrow("more than 10 embeds");
		expect(() =>
			wireEmbeds(
				Array.from({ length: 2 }, () =>
					embed({ description: "x".repeat(3001) }),
				),
			),
		).toThrow("embeds longer than 6000 characters in all");
		expect(() =>
			wireEmbeds([
				embed({
					fields: Array.from({ length: 26 }, () => ({
						name: "n",
						value: "v",
					})),
				}),
			]),
		).toThrow("embed fields longer than 25");
	});

	it("never add pings: Discord doesn't notify from embeds", () => {
		const m = {
			...message("hi"),
			embeds: [
				embed({
					description: markup`${mention({ user: "1", ping: true })}`,
				}),
			],
		};
		expect(wireMessage(m).allowed_mentions).toEqual({
			parse: [],
			users: [],
			roles: [],
		});
		expect(wireMessage(m).embeds).toEqual([{ description: "<@1>" }]);
	});

	it("are sent only when set; [] clears them on an edit", () => {
		expect("embeds" in wireMessage(message("x"))).toBe(false);
		expect(wireMessage({ ...message("x"), embeds: [] }).embeds).toEqual([]);
	});
});

describe("uploads, polls, silent messages", () => {
	it("uploads are attachments in the JSON and files beside it", () => {
		const data = new Uint8Array([1, 2]);
		const m = {
			...message("files"),
			files: [
				{ name: "a.png", data, description: "a board" },
				{
					name: "b.txt",
					data,
					spoiler: true,
					contentType: "text/plain",
				},
			],
		};
		expect(wireMessage(m).attachments).toEqual([
			{ id: 0, filename: "a.png", description: "a board" },
			{ id: 1, filename: "SPOILER_b.txt" },
		]);
		expect(wireFiles(m)).toEqual([
			{ name: "a.png", data },
			{ name: "SPOILER_b.txt", data, contentType: "text/plain" },
		]);
		expect(wireFiles(message("none"))).toEqual([]);
	});

	it("a poll in Discord's shape", () => {
		const m = {
			...message(undefined),
			poll: {
				question: "Which?",
				answers: [
					{ text: "a", emoji: "🍎" },
					{ text: "b", emoji: "<:b:123>" },
					{ text: "c" },
				],
				hours: 2,
				multiselect: true,
			},
		};
		expect(wireMessage(m).poll).toEqual({
			question: { text: "Which?" },
			answers: [
				{ poll_media: { text: "a", emoji: { name: "🍎" } } },
				{ poll_media: { text: "b", emoji: { id: "123" } } },
				{ poll_media: { text: "c" } },
			],
			duration: 2,
			allow_multiselect: true,
		});
	});

	it("silent sets SUPPRESS_NOTIFICATIONS", () => {
		expect(wireMessage({ ...message("x"), silent: true }).flags).toBe(4096);
		expect("flags" in wireMessage(message("x"))).toBe(false);
	});

	it("suppressEmbeds sets SUPPRESS_EMBEDS, with silent too", () => {
		expect(
			wireMessage({ ...message("x"), suppressEmbeds: true }).flags,
		).toBe(4);
		expect(
			wireMessage({ ...message("x"), suppressEmbeds: true, silent: true })
				.flags,
		).toBe(4 | 4096);
	});

	it("replyPing notifies the replied message's author, only with replyTo", () => {
		const reply = { ...message("x"), replyTo: "5" };
		expect(wireMessage(reply).allowed_mentions.replied_user).toBe(
			undefined,
		);
		expect(
			wireMessage({ ...reply, replyPing: true }).allowed_mentions
				.replied_user,
		).toBe(true);
		expect(
			wireMessage({ ...message("x"), replyPing: true }).allowed_mentions
				.replied_user,
		).toBe(undefined);
	});
});
