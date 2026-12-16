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
	raw,
	reply,
	runnerHasIn,
	type Ctx,
	type FetchedMessage,
	type Response,
	MAX_CONTENT,
} from "../../framework";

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
		raw(
			`You need View Channel and Read Message History in <#${m.channelId}> to view the message source.`,
		),
	);
}

/** `head`, then `text` in a code block if it fits a message and can't end the block early. */
function inCodeBlock(head: string, text: string): string | undefined {
	const shown = `${head}\n\`\`\`\n${text}\n\`\`\``;
	return shown.length <= MAX_CONTENT && !text.includes("```")
		? shown
		: undefined;
}

/** The source: in a code block, or as a file when it doesn't fit one; privately. */
export function source(ctx: Ctx, m: FetchedMessage): Response {
	const link = messageUrl(ctx, m);
	if (m.layout) {
		const design = postedDesign(ctx.t, m);
		if (typeof design !== "string") {
			const code = designCode(design);
			const head = `${link} is a design: ${editorMarkdown("open it in the editor", design)}, or copy its design code:`;
			return answer(inCodeBlock(head, code), head, code, "design.txt");
		}
	}
	if (!m.content)
		return reply(raw(`${link} has no text: only embeds or files.`), {
			visibility: "private",
		});
	const head = `The text of ${link}, with its formatting:`;
	return answer(inCodeBlock(head, m.content), head, m.content, "source.md");
}

function answer(
	inline: string | undefined,
	head: string,
	text: string,
	name: string,
): Response {
	if (inline !== undefined)
		return reply(raw(inline), { visibility: "private" });
	return reply(
		{
			text: raw(head),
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
