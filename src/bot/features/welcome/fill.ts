// {Mention} and {Name} in a welcome or goodbye message, filled in.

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
