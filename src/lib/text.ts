/** Removes @everyone/@here and all user, role and channel mentions. */
export const stripMentions = (msg: string): string => {
	// until nothing changes: removing one can join the text around it into
	// another ("@@everyoneeveryone", "<<@1>@&2>")
	for (;;) {
		const next = msg
			.replace(/@(everyone|here)/g, "")
			.replace(/<@.+?>/g, "")
			.replace(/<#.+?>/g, "");
		if (next === msg) return next;
		msg = next;
	}
};

/** "a", "a and b", "a, b, and c" (`joiner` "or": "a, b, or c"); `empty` for none. */
export function humanList(
	items: readonly string[],
	joiner: "and" | "or",
	empty = "",
): string {
	if (items.length === 0) return empty;
	if (items.length <= 2) return items.join(` ${joiner} `);
	return items
		.map((a, i) => (i === items.length - 1 ? joiner + " " : "") + a)
		.join(", ");
}

/** 1st, 2nd, 3rd, 4th, 11th, 21st, 111th… */
export function ordinal(n: number): string {
	const lastTwo = n % 100;
	const last = n % 10;
	const suffix =
		lastTwo > 10 && lastTwo < 20 // 11th, 12th, 13th
			? "th"
			: last === 1
				? "st"
				: last === 2
					? "nd"
					: last === 3
						? "rd"
						: "th";
	return n + suffix;
}

/** `text` cut to at most `max` characters, ending in "…" when it was cut. */
export function truncate(text: string, max: number): string {
	return text.length > max ? text.substring(0, max - 1) + "…" : text;
}
