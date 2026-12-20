// {Mention} and {Name} in a text members store for the bot to post about a member (a
// welcome or goodbye message, a ticket's texts), filled in, and cut to fit when that makes
// them too long to post.

import { MAX_CONTENT } from "./limits";
import { escapeNoPings, type Text } from "./markup";
import type { Catalog } from "./i18n";

/** Each `key` in `str` replaced by its value; a value can't contain another key's result. */
function replaceAll(str: string, values: [string, string][]): string {
	// values is never empty: the caller passes pairs and the recursion stops at the last
	const [key, value] = values[0]!;
	return str
		.split(key)
		.map((part) =>
			values.length > 1 ? replaceAll(part, values.slice(1)) : part,
		)
		.join(value);
}

/** `text` with {Mention} and {Name} replaced by these (as they are: escape a name first). */
export function fillMember(
	text: string,
	member: { mention: string; name: string },
): string {
	return replaceAll(text, [
		["{Mention}", member.mention],
		["{Name}", member.name],
	]);
}

/** What {Mention} and {Name} are for `user`: their mention, and their name escaped (or their mention, without one). */
export function memberValues(user: { id: string; name?: string }): {
	mention: string;
	name: string;
} {
	const mention = `<@${user.id}>`;
	return { mention, name: escapeNoPings(user.name || "") || mention };
}

/**
 * Why `text` won't fit when it's posted as a message's content with `added` characters the
 * bot puts around it, as typed: {Mention} and {Name} count as written, and a text that only
 * grows past the limit once they're filled in is cut to fit when posted (fitToPost);
 * undefined if it fits.
 */
export function tooLongToPost(
	t: Catalog,
	text: string,
	added = 0,
): Text | undefined {
	const length = text.length + added;
	if (length <= MAX_CONTENT) return undefined;
	return t.framework.tooLong(MAX_CONTENT, length);
}

const ELLIPSIS = "…";
/** what closes a code block cut open */
const CLOSE_FENCE = "\n```";
/** How far back a cut looks for a space, so as not to cut a word or a link in two. */
const WORD_SLACK = 100;

/** `text` cut to `room` characters, then back out of anything it would cut in two. */
function cutTo(text: string, room: number): string {
	let kept = text.slice(0, Math.max(room, 0));
	// not between a surrogate pair's halves
	if (/[\uD800-\uDBFF]$/.test(kept)) kept = kept.slice(0, -1);
	// not inside a mention, a channel, a custom emoji, a timestamp or a command: <@1>, <#1>,
	// <:name:1>, <t:1>, </name:1>
	const open = kept.lastIndexOf("<");
	if (
		open > kept.lastIndexOf(">") &&
		/^<(?:@[!&]?\d|#\d|a?:\w|t:\d|\/\w)/.test(text.slice(open))
	)
		kept = kept.slice(0, open);
	// at the end of a word, if one ended not long before
	if (
		kept.length < text.length &&
		/\S$/.test(kept) &&
		/^\S/.test(text.slice(kept.length))
	) {
		const space = kept.search(/\s\S*$/);
		if (space >= 0 && kept.length - space <= WORD_SLACK)
			kept = kept.slice(0, space);
	}
	// a backslash at the end would escape the ellipsis
	return kept.trimEnd().replace(/\\+$/, "");
}

/**
 * `text` (filled in) as it fits in `room` characters, a message's content by default: as it
 * is if it fits, else cut with "…" at the end, at the end of a word, never inside a
 * mention, and with a code block it cuts open closed again.
 */
export function fitToPost(text: string, room: number = MAX_CONTENT): string {
	if (text.length <= room) return text;
	const kept = cutTo(text, room - ELLIPSIS.length);
	if ((kept.match(/```/g) ?? []).length % 2 === 0) return kept + ELLIPSIS;
	const closed = cutTo(text, room - ELLIPSIS.length - CLOSE_FENCE.length);
	return (closed.match(/```/g) ?? []).length % 2 === 0
		? closed + ELLIPSIS
		: closed + ELLIPSIS + CLOSE_FENCE;
}
