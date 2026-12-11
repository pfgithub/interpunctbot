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

/** "a", "a and b", "a, b, and c" (`joiner` "or": "a, b, or c"). */
export function humanList(
	items: readonly string[],
	joiner: "and" | "or",
): string {
	if (items.length <= 2) return items.join(` ${joiner} `);
	return items
		.map((a, i) => (i === items.length - 1 ? joiner + " " : "") + a)
		.join(", ");
}
