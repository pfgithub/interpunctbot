// View source (Apps → View source): a message's text with its formatting, for anyone who can
// read its channel, privately. Text that fits shows in a code block, ready to copy; longer
// text comes as a file. A fancy message of the bot's shows its design code, with Open in
// editor.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import {
	button,
	designCode,
	editorLink,
	fail,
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
	type Row,
	MAX_CONTENT,
	Plain,
} from "../../framework";
import type { Design } from "../../framework";

/** Discord's longest link button URL. */
const MAX_BUTTON_URL = 512;
import { markdownOf } from "../../framework";

/** The user can read `m`'s channel and its history. */
function canReadSource(ctx: Ctx, m: FetchedMessage): boolean {
	return runnerHasIn(ctx, m.channelId, P.ViewChannel | P.ReadMessageHistory);
}

/** Why the user can't read `m`'s source, or undefined if they can. */
export function sourceRefusal(
	ctx: Ctx,
	m: FetchedMessage,
): Response | undefined {
	if (canReadSource(ctx, m)) return undefined;
	return fail(
		ctx.t.msgtools.source.needPermissions(channelMention(m.channelId)),
	);
}

/** `head`, then `text` in a code block if it fits a message and can't end the block early. */
function inCodeBlock(head: Text, text: string): Text | undefined {
	const shown = concatText(head, userMarkdown(`\n\`\`\`\n${text}\n\`\`\``));
	return markdownOf(shown).length <= MAX_CONTENT && !text.includes("```")
		? shown
		: undefined;
}

/**
 * Open in editor: the editor opened on the design, or the bare editor when the link is too
 * long for a button (the code is in the answer, to paste there).
 */
function openInEditor(ctx: Ctx, design: Design): Row<never> {
	const link = editorLink(design);
	return [
		button({
			label: ctx.t.msgtools.source.openInEditor,
			url: link.length <= MAX_BUTTON_URL ? link : link.split("#")[0]!,
		}),
	];
}

/** The source: in a code block, or as a file when it doesn't fit one; privately. */
export function source(ctx: Ctx, m: FetchedMessage): Response {
	if (m.layout) {
		const design = postedDesign(ctx.t, m);
		if (!(design instanceof Plain)) {
			const code = designCode(design);
			const head = ctx.t.msgtools.source.design;
			return answer(inCodeBlock(head, code), head, code, "design.txt", [
				openInEditor(ctx, design),
			]);
		}
	}
	if (!m.content)
		return reply(ctx.t.msgtools.source.noText, { visibility: "private" });
	const head = ctx.t.msgtools.source.text;
	return answer(inCodeBlock(head, m.content), head, m.content, "source.md");
}

function answer(
	inline: Text | undefined,
	head: Text,
	text: string,
	name: string,
	rows: Row<never>[] = [],
): Response {
	if (inline !== undefined)
		return reply({ text: inline, rows }, { visibility: "private" });
	return reply(
		{
			text: head,
			rows,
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
