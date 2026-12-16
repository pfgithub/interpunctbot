// spoiler: post a file as a spoiler, with text hidden too if given. The text command posts
// the file attached to it and deletes the command, saying who sent it; the slash command's
// answer is the post (Discord shows who used it).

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

/** All of `text` hidden: its own | are escaped, so a || in it doesn't end the spoiler. */
const hidden = (text: string) => `||${text.replace(/\|/g, "\\|")}||`;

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
			'- With the slash command, pick the file and add text if you like: {Interpunct} posts both as spoilers.\n- In the text form, attach one file to your command and add text if you like. {Interpunct} deletes your message and posts "@you sent a spoiler:" with your text and the file, both hidden as spoilers. It needs Manage Messages in the channel for this.',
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

		const data = await download(file.url);
		if (data === "too large") return fail(TOO_LARGE);
		await ctx.discord.send(ctx.channelId, {
			text: raw(
				`<@${ctx.user.id}> sent a spoiler: ${text ? hidden(text) : ""}`,
			),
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
		text: arg.optional(
			arg.words({ description: "Text to post hidden with the file" }),
		),
	},
	run: (_ctx, { image, text }) =>
		// deferred: the download can take a while
		defer("public", async () => {
			const data = await download(image.url);
			if (data === "too large") return fail(TOO_LARGE);
			return reply({
				// Discord shows who used the command above it
				text: raw(text ? hidden(text) : "Spoiler"),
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
