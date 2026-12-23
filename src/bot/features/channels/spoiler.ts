// spoiler: post a file as a spoiler, with text hidden too if given, for phones, where
// Discord's own app can't mark a picture as a spoiler. The text command posts the file
// attached to it and deletes the command, saying who sent it; the slash command's answer is
// the post (Discord shows who used it). Both keep the uploader's alt text.

import { logger } from "../../../observability/log";
import { fetchBytes } from "../../../lib/fetch-bytes";
import {
	arg,
	command,
	defer,
	fail,
	mention,
	noAnswer,
	reply,
	userMarkdown,
	userPlain,
	type Text,
} from "../../framework";

const log = logger("spoiler");

/** Discord's upload limit (25 MiB): a bigger file couldn't be posted again. */
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/**
 * All of `text` (the member's own markdown) hidden: its own | are escaped, so a || in it
 * doesn't end the spoiler.
 */
const hidden = (text: string): Text =>
	userMarkdown(`||${text.replace(/\|/g, "\\|")}||`);

/** The attachment's bytes, or "too large"; a download that stalls 30 seconds fails. */
function download(url: string): Promise<Uint8Array | "too large"> {
	return fetchBytes(url, { maxBytes: MAX_FILE_BYTES, timeoutMs: 30_000 });
}

const spoilerText = command({
	name: "spoiler",
	docs: {
		args: { text: { optional: true } },
		path: "/help/channels/spoiler",
		description: (t) => t.channels.spoiler.description,
		extendedDescription: (t) => t.channels.spoiler.extendedDescription,
		examples: (t) => t.channels.spoiler.examples,
	},
	args: {
		text: arg.words({ description: (t) => t.channels.spoiler.args.text }),
	},
	requires: { textOnly: true, bot: ["manage_messages"] },
	slash: false,
	async run(ctx, { text }) {
		const msg = ctx.textMessage;
		const files = msg?.attachments ?? [];
		if (!msg || files.length === 0)
			return fail(ctx.t.channels.spoiler.attach);
		if (files.length > 1) return fail(ctx.t.channels.spoiler.attachOne);
		const file = files[0]!; // exactly one, checked above

		const data = await download(file.url);
		if (data === "too large") return fail(ctx.t.channels.spoiler.tooLarge);
		await ctx.discord.send(ctx.channelId, {
			text: ctx.guildT.channels.spoiler.sent(
				mention({ user: ctx.user.id, ping: false }),
				text ? hidden(text) : "",
			),
			files: [
				{
					name: file.filename,
					spoiler: true,
					data,
					contentType: file.contentType,
					// the uploader's own alt text
					...(file.description === undefined
						? {}
						: { description: userPlain(file.description) }),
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
		description: (t) => t.channels.spoiler.description,
	},
	args: {
		image: arg.attachment({
			description: (t) => t.channels.spoiler.args.image,
		}),
		text: arg.optional(
			arg.words({ description: (t) => t.channels.spoiler.args.text }),
		),
	},
	run: (ctx, { image, text }) =>
		// deferred: the download can take a while
		defer("public", async () => {
			const data = await download(image.url);
			if (data === "too large")
				return fail(ctx.t.channels.spoiler.tooLarge);
			return reply({
				// Discord shows who used the command above it: the file alone is enough
				...(text ? { text: hidden(text) } : {}),
				files: [
					{
						name: image.filename,
						spoiler: true,
						data,
						contentType: image.content_type,
						// the uploader's own alt text
						...(image.description === undefined
							? {}
							: { description: userPlain(image.description) }),
					},
				],
			});
		}),
});

export const spoilerCommands = [spoilerText, spoilerSlash];
