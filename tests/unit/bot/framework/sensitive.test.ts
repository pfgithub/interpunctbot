// The bot's messages with pictures Discord marks as sensitive (src/bot/framework/sensitive.ts):
// deleted when Discord's answer to the send has the flags, or a later Message Update does.

import { describe, expect, it } from "vitest";
import {
	SensitivePictures,
	WATCH_MS,
} from "../../../../src/bot/framework/sensitive";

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
		await s.sent("c", { id: "6", flags: V2, attachments: [{ flags: 32 }] }); // animated
		await s.updated({
			id: "6",
			channel_id: "c",
			attachments: [{ flags: 64 }],
		});
		expect(removed).toEqual(["c/6"]);
	});

	it("stops watching after a while, and ignores other messages", async () => {
		const { s, removed, later } = setup();
		await s.sent("c", withPicture("3"));
		await s.updated({ ...withPicture("4", 1), channel_id: "c" });
		await s.sent("c", { id: "5", flags: 0, attachments: [{ flags: 16 }] }); // not a layout
		later(WATCH_MS + 1);
		await s.updated({ ...withPicture("3", 4), channel_id: "c" });
		expect(removed).toEqual([]);
	});
});
