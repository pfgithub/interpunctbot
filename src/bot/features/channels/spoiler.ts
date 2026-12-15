// spoiler: post a file as a spoiler. The two forms differ: the text command posts the file
// attached to it with its text, both hidden, and deletes the command; the slash command
// posts only the file.

import { logger } from "../../../observability/log";
import { fetchBytes } from "../../../lib/fetch-bytes";
import {
	arg,
	command,
	defer,
	fail,
	noAnswer,
	raw,
	reply,
} from "../../framework";

const log = logger("spoiler");

/** Discord's upload limit (25 MiB): a bigger file couldn't be posted again. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const TOO_LARGE = "That file is too big for me to post again: 25 MB at most.";

/** The attachment's bytes, or "too large"; a download that stalls 30 seconds fails. */
function download(url: string): Promise<Uint8Array | "too large"> {
	return fetchBytes(url, { maxBytes: MAX_FILE_BYTES, timeoutMs: 30_000 });
}

const spoilerText = command({
	name: "spoiler",
	docs: {
		args: { text: { optional: true } },
		path: "/help/channels/spoiler",
		description: "Post an image or file as a spoiler.",
		extendedDescription:
			'- With the slash command, pick the file: {Interpunct} posts it as a spoiler.\n- In the text form, attach one file to your command and add text if you like. {Interpunct} deletes your message and posts "@you sent a spoiler:" with your text and the file, both hidden as spoilers. It needs Manage Messages in the channel for this.',
		examples: ["spoiler secret"],
	},
	args: {
		text: arg.words({ description: "Text to post hidden with the file" }),
	},
	requires: { textOnly: true, bot: ["manage_messages"] },
	slash: false,
	async run(ctx, { text }) {
		const msg = ctx.textMessage;
		const files = msg?.attachments ?? [];
		if (!msg || files.length === 0) return fail("Attach an image.");
		if (files.length > 1) return fail("Attach only one image.");
		const file = files[0]!; // exactly one, checked above
		// all of it hidden: its own | are escaped, so a || in it doesn't end the spoiler
		const hidden = text && `||${text.replace(/\|/g, "\\|")}||`;
		const data = await download(file.url);
		if (data === "too large") return fail(TOO_LARGE);
		await ctx.discord.send(ctx.channelId, {
			text: raw(`<@${ctx.user.id}> sent a spoiler: ${hidden}`),
			files: [
				{
					name: file.filename,
					spoiler: true,
					data,
					contentType: file.contentType,
				},
			],
		});
		await ctx.discord
			.deleteMessages(ctx.channelId, [msg.id])
			.catch((e: unknown) =>
				log.warn("deleting the command failed", { err: e }),
			);
		return noAnswer;
	},
});

const spoilerSlash = command({
	name: "spoiler",
	text: false,
	docs: {
		page: false,
		description: "Post an image or file as a spoiler.",
	},
	args: {
		image: arg.attachment({
			description: "The image or file to post as a spoiler",
		}),
	},
	run: (_ctx, { image }) =>
		// deferred: the download can take a while
		defer("public", async () => {
			const data = await download(image.url);
			if (data === "too large") return fail(TOO_LARGE);
			return reply({
				text: raw("Spoiler"),
				files: [
					{
						name: image.filename,
						spoiler: true,
						data,
						contentType: image.content_type,
						description: image.description,
					},
				],
			});
		}),
});

export const spoilerCommands = [spoilerText, spoilerSlash];
