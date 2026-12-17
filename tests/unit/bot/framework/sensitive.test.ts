// The bot's messages with pictures Discord marks as sensitive (src/bot/framework/sensitive.ts):
// deleted when Discord's answer to the send has the flags, or a later Message Update does; a
// message sent with ifMarked loses only its marked files instead.

import { describe, expect, it } from "vitest";
import {
	SensitivePictures,
	WATCH_MS,
} from "../../../../src/bot/framework/sensitive";
import { message } from "../../../../src/bot/framework/message";
import { raw } from "../../../../src/bot/framework/markup";
import { en } from "../../../../src/bot/catalogs";
import { markdownOf, plainOf, Plain } from "../../../../src/bot/framework";

const V2 = 1 << 15;
const withPicture = (id: string, flags?: number) => ({
	id,
	flags: V2,
	components: [
		{
			type: 17,
			components: [
				{ type: 10, content: "hi" },
				{
					type: 12,
					items: [
						{
							media: {
								url: "https://cdn.discordapp.com/attachments/1/2/a.png",
								...(flags === undefined
									? {}
									: { content_scan_metadata: { flags } }),
							},
						},
					],
				},
			],
		},
	],
});

function setup() {
	const removed: string[] = [];
	let now = 1000;
	const s = new SensitivePictures(
		en,
		async (channelId, id) => {
			removed.push(`${channelId}/${id}`);
		},
		() => now,
	);
	return { s, removed, later: (ms: number) => (now += ms) };
}

describe("sensitive pictures", () => {
	it("deletes a message Discord answered with a marked picture", async () => {
		const { s, removed } = setup();
		await s.sent("c", withPicture("1", 1));
		expect(removed).toEqual(["c/1"]);
	});

	it("keeps a clean one, and deletes it when an update marks its picture", async () => {
		const { s, removed } = setup();
		await s.sent("c", withPicture("2", 0));
		await s.updated({ ...withPicture("2", 0), channel_id: "c" });
		expect(removed).toEqual([]);
		await s.updated({ ...withPicture("2", 2), channel_id: "c" });
		expect(removed).toEqual(["c/2"]);
	});

	it("reads an uploaded file's attachment flags", async () => {
		const { s, removed } = setup();
		await s.sent("c", {
			id: "6",
			flags: V2,
			attachments: [{ filename: "a.gif", flags: 32 }], // animated
		});
		await s.updated({
			id: "6",
			channel_id: "c",
			attachments: [{ filename: "a.gif", flags: 64 }],
		});
		expect(removed).toEqual(["c/6"]);
	});

	it("stops watching after a while, and ignores other messages", async () => {
		const { s, removed, later } = setup();
		await s.sent("c", withPicture("3"));
		await s.updated({ ...withPicture("4", 1), channel_id: "c" });
		await s.sent("c", {
			id: "5",
			flags: 0,
			attachments: [{ filename: "a.png", flags: 16 }], // not a layout
		});
		later(WATCH_MS + 1);
		await s.updated({ ...withPicture("3", 4), channel_id: "c" });
		expect(removed).toEqual([]);
	});

	describe("ifMarked", () => {
		function withReplace() {
			const removed: string[] = [];
			const replaced: {
				id: string;
				text: string;
				keep: readonly string[];
			}[] = [];
			const s = new SensitivePictures(
				en,
				async (channelId, id) => {
					removed.push(`${channelId}/${id}`);
				},
				() => 1000,
				async (_channelId, id, view, keep) => {
					replaced.push({
						id,
						text:
							"text" in view ? (markdownOf(view.text) ?? "") : "",
						keep,
					});
				},
			);
			return { s, removed, replaced };
		}
		const ifMarked = (names: readonly Plain[]) =>
			message(raw("left out: " + names.map(plainOf).join(", ")));
		const files = (bad: number) => [
			{ id: "a1", filename: "ok.png", flags: 0 },
			{ id: "a2", filename: "bad.png", flags: bad },
		];

		it("a plain message's marked file is taken off, the others kept", async () => {
			const { s, removed, replaced } = withReplace();
			await s.sent(
				"c",
				{ id: "7", flags: 0, attachments: files(16) },
				ifMarked,
			);
			expect(removed).toEqual([]);
			expect(replaced).toEqual([
				{ id: "7", text: "left out: bad.png", keep: ["a1"] },
			]);
		});

		it("watched even when it isn't a layout: marked in an update, edited", async () => {
			const { s, removed, replaced } = withReplace();
			await s.sent(
				"c",
				{ id: "8", flags: 0, attachments: files(0) },
				ifMarked,
			);
			expect(replaced).toEqual([]);
			await s.updated({
				id: "8",
				channel_id: "c",
				attachments: files(128),
			});
			expect(removed).toEqual([]);
			expect(replaced.map((r) => r.keep)).toEqual([["a1"]]);
		});

		it("a marked picture by link still deletes the message", async () => {
			const { s, removed, replaced } = withReplace();
			await s.sent("c", withPicture("9", 1), ifMarked);
			expect(replaced).toEqual([]);
			expect(removed).toEqual(["c/9"]);
		});
	});
});
