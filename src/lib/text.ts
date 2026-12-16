import { everyonePings } from "./allowed-mentions";

/** Removes @everyone/@here and all user, role and channel mentions. */
export function stripMentions(msg: string): string {
	// until nothing changes: removing one can join the text around it into
	// another ("@@everyoneeveryone", "<<@1>@&2>")
	for (;;) {
		const next = msg
			.replace(everyonePings(), "")
			.replace(/<@.+?>/g, "")
			.replace(/<#.+?>/g, "");
		if (next === msg) return next;
		msg = next;
	}
}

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

const ORDINAL_SUFFIXES = new Map([
	[1, "st"],
	[2, "nd"],
	[3, "rd"],
]);

/** 1st, 2nd, 3rd, 4th, 11th, 21st, 111th… */
export function ordinal(n: number): string {
	const lastTwo = n % 100;
	// 11th, 12th, 13th
	if (lastTwo > 10 && lastTwo < 20) return n + "th";
	return n + (ORDINAL_SUFFIXES.get(n % 10) ?? "th");
}

/** `text` cut to at most `max` characters, ending in "…" when it was cut. */
export function truncate(text: string, max: number): string {
	return text.length > max ? text.substring(0, max - 1) + "…" : text;
}

/** The first line that has text, cut to `max` characters ("…" at the end if cut); "" if none. */
export function firstLine(text: string, max = 120): string {
	return truncate(text.split("\n").find((l) => l.trim()) ?? "", max);
}

/**
 * `text` with its first character capitalized ("messages from bots" → "Messages from
 * bots"). Private-use characters before it (the string review's marks, in its recording
 * build) are skipped.
 */
export function capitalize(text: string): string {
	return text.replace(
		/^(\p{Co}*)(.)/su,
		(_, marks: string, c: string) => marks + c.toUpperCase(),
	);
}

/**
 * `text` as a sentence: capitalized, and ending in ".", "?" or "!" ("no number given" →
 * "No number given."). Private-use characters at the end (the string review's marks, in
 * its recording build) don't count as the end.
 */
export function sentence(text: string): string {
	const t = capitalize(text);
	return /[.?!]\p{Co}*$/u.test(t) ? t : t + ".";
}

/** `word` for 1, its plural (`word` + "s" unless given) for any other count. */
export function plural(n: number, word: string, many = word + "s"): string {
	return n === 1 ? word : many;
}

/**
 * An audit log entry's reason: what was done and by whom ("Set by Alice (123)"). The audit
 * log shows text as it is, so a mention would show as `<@123>`.
 */
export function auditReason(
	done: string,
	by: { id: string; name?: string },
): string {
	return by.name ? `${done} by ${by.name} (${by.id})` : `${done} by ${by.id}`;
}
