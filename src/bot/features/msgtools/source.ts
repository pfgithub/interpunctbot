// View source (Apps → interpunct): a message's text with its formatting, for anyone who can
// read its channel, privately. Text that fits shows in a code block, ready to copy; longer
// text comes as a file. A fancy message of the bot's shows its design code, with a link
// that opens it in the editor.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	designCode,
	editorMarkdown,
	fail,
	messageUrl,
	postedDesign,
	reply,
	channelMention,
	concatText,
	userMarkdown,
	type Text,
	runnerHasIn,
	type Ctx,
	type FetchedMessage,
	type Response,
	MAX_CONTENT,
} from "../../framework";
import { frameworkMarkdown } from "./write";

/** The user can read `m`'s channel and its history. */
export function canReadSource(ctx: Ctx, m: FetchedMessage): boolean {
	return runnerHasIn(ctx, m.channelId, P.ViewChannel | P.ReadMessageHistory);
}

/** Why the user can't read `m`'s source, or undefined if they can. */
export function sourceRefusal(
	ctx: Ctx,
	m: FetchedMessage,
): Response | undefined {
	if (canReadSource(ctx, m)) return undefined;
	return fail(
		ctx.t.msgtools.source.needPermission(channelMention(m.channelId)),
	);
}

/** `head`, then `text` in a code block if it fits a message and can't end the block early. */
function inCodeBlock(head: Text, text: string): Text | undefined {
	const shown = concatText(head, userMarkdown(`\n\`\`\`\n${text}\n\`\`\``));
	return shown.markdown.length <= MAX_CONTENT && !text.includes("```")
		? shown
		: undefined;
}

/** The source: in a code block, or as a file when it doesn't fit one; privately. */
export function source(ctx: Ctx, m: FetchedMessage): Response {
	const link = frameworkMarkdown(messageUrl(ctx, m));
	if (m.layout) {
		const design = postedDesign(ctx.t, m);
		if (typeof design !== "string") {
			const code = designCode(design);
			const head = ctx.t.msgtools.source.design(
				link,
				frameworkMarkdown(
					editorMarkdown(ctx.t.msgtools.source.openInEditor, design),
				),
			);
			return answer(inCodeBlock(head, code), head, code, "design.txt");
		}
	}
	if (!m.content)
		return reply(ctx.t.msgtools.source.noText(link), {
			visibility: "private",
		});
	const head = ctx.t.msgtools.source.text(link);
	return answer(inCodeBlock(head, m.content), head, m.content, "source.md");
}

function answer(
	inline: Text | undefined,
	head: Text,
	text: string,
	name: string,
): Response {
	if (inline !== undefined) return reply(inline, { visibility: "private" });
	return reply(
		{
			text: head,
			files: [
				{
					name,
					data: Buffer.from(text, "utf-8"),
					contentType: name.endsWith(".md")
						? "text/markdown"
						: "text/plain",
				},
			],
		},
		{ visibility: "private" },
	);
}
