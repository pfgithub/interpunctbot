// Use picture (Apps → interpunct on a message with a picture): a picture for a fancy design.
// Designs take their pictures from a message someone posted in Discord, never an upload to
// the bot or a web address: Discord keeps the file (the bot keeps no copy), and has scanned
// it, so its content scanning flags are read here and a flagged picture is refused. The
// link works as long as the message is there; the bot sends it without checking.
//
// The website's editor has no backend, so the answer carries the picture into it: the
// link to paste as a picture's Image URL, and editor links that open the welcome or goodbye
// message (or a new design) with the picture already in it. The link given is the signed
// one, so the editor can show it for a day; the bot drops the signature when the design
// comes back (design.ts pictureLink).

import {
	editorMarkdown,
	fail,
	layout,
	messageAction,
	pictureLink,
	raw,
	reply,
	SENSITIVE,
	starterDesign,
	textBlock,
	withPictures,
	type Ctx,
	type FetchedMessage,
	type Response,
} from "../../framework";
import { globalConfig } from "../../../config";
import { checkRequires } from "../../framework/requires";
import { memberDesigns } from "../welcome/panel";

const MANAGE_BOT = { guild: true, runner: ["manage_bot"] } as const;

/** the message's pictures Discord hosts (images by type, or by name if it has none) */
function pictures(m: FetchedMessage) {
	return (m.files ?? []).filter(
		(f) =>
			(f.contentType
				? f.contentType.startsWith("image/")
				: /\.(png|jpe?g|gif|webp|avif)$/i.test(f.filename)) &&
			pictureLink(f.url) !== undefined,
	);
}

async function denied(ctx: Ctx): Promise<boolean> {
	return !!(await checkRequires(MANAGE_BOT, ctx, {
		ownerIds: globalConfig.owners,
	}));
}

export const usePicture = messageAction({
	id: "picture",
	label: "Use picture",
	offer: async (ctx, m) => pictures(m).length > 0 && !(await denied(ctx)),
	async run(ctx, m): Promise<Response> {
		if (await denied(ctx))
			return fail(
				"Pictures are for the bot's messages, which need Manage Server (or the role set in /settings → General).",
			);
		const all = pictures(m);
		if (!all.length) return fail("That message has no picture.");
		const ok = all.filter((f) => (f.flags & SENSITIVE) === 0);
		if (!ok.length)
			return fail(
				all.length === 1
					? "Discord marked that picture as sensitive, so it can't go in the bot's messages."
					: "Discord marked those pictures as sensitive, so they can't go in the bot's messages.",
			);
		const urls = ok.map((f) => f.url);
		const starts = [
			...(ctx.guild ? await memberDesigns(ctx.guild.id) : []).map(
				({ w, design }) =>
					editorMarkdown(
						`${w === "welcome" ? "Welcome" : "Goodbye"} message with ${urls.length === 1 ? "this picture" : "these pictures"}`,
						withPictures(design, urls),
					),
			),
			editorMarkdown(
				"A new design",
				withPictures(starterDesign("Your text here"), urls),
			),
		];
		const skipped = all.length - ok.length;
		return reply(
			layout([
				textBlock(
					raw(
						[
							urls.length === 1
								? "Paste this link as a picture's Image URL in the editor:"
								: "Paste these links as pictures' Image URLs in the editor:",
							...urls.map((u) => "```\n" + u + "\n```"),
							"Or open the editor with it already in: " +
								starts.join(" · "),
							...(skipped
								? [
										`Discord marked ${skipped === 1 ? "one picture" : `${skipped} pictures`} in that message as sensitive, so I left ${skipped === 1 ? "it" : "them"} out.`,
									]
								: []),
							"-# The picture lasts as long as that message: deleting the message takes it out of the designs that use it.",
						].join("\n"),
					),
				),
			]),
			{ visibility: "private" },
		);
	},
});
