// {Mention} and {Name} in a text members store for the bot to post about a member (a
// welcome or goodbye message, a ticket's texts), filled in.

import { escapeNoPings } from "./markup";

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
