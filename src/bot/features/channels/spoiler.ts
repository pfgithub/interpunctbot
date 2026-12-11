// spoiler: post a file as a spoiler. The two forms differ: the text command posts the file
// attached to it with its text, both hidden, and deletes the command; the slash command
// posts only the file.

import { log } from "../../../log";
import { arg, command, defer, fail, none, raw, reply } from "../../framework";

async function download(url: string): Promise<Uint8Array> {
	const res = await fetch(url);
	if (!res.ok) throw new Error(`attachment download: HTTP ${res.status}`);
	return new Uint8Array(await res.arrayBuffer());
}

const spoilerText = command({
	name: "spoiler",
	docs: {
		path: "/help/depricated/spoiler",
		usage: "spoiler {Required|message}",
		description: "send a spoiler",
		examples: [],
	},
	args: { text: arg.words({ description: "Text to hide with the file" }) },
	requires: { textOnly: true, bot: ["manage_messages"] },
	slash: false,
	async run(ctx, { text }) {
		const msg = ctx.textMessage;
		const files = msg?.attachments ?? [];
		if (!msg || files.length === 0) return fail("Attach an image.");
		if (files.length > 1) return fail("Attach only one image.");
		const [file] = files;
		const hidden = text && !text.includes("||") ? `||${text}||` : text;
		await ctx.discord.send(ctx.channelId, {
			text: raw(`<@${ctx.user.id}> sent a spoiler: ${hidden}`),
			files: [
				{
					name: "SPOILER_" + file.filename,
					data: await download(file.url),
					contentType: file.contentType,
				},
			],
		});
		await ctx.discord
			.deleteMessages(ctx.channelId, [msg.id])
			.catch((e) =>
				log.warn("spoiler: deleting the command failed", { err: e }),
			);
		return none;
	},
});

const spoilerSlash = command({
	name: "spoiler",
	text: false,
	docs: {
		page: false,
		description:
			"Send an image as a spoiler, helpful for discord mobile users",
	},
	errorStyle: "fancy",
	args: {
		image: arg.attachment({
			description: "The image will be uploaded as a spoiler",
		}),
	},
	run: (_ctx, { image }) =>
		// deferred: the download can take a while
		defer("public", async () =>
			reply({
				text: raw("Spoiler"),
				files: [
					{
						name: "SPOILER_" + image.filename,
						data: await download(image.url),
						contentType: image.contentType,
						description: image.description,
					},
				],
			}),
		),
});

export const spoiler = [spoilerText, spoilerSlash];
