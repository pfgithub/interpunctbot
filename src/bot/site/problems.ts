// A "Common problems" list on the website: each item is what goes wrong (the bot's message
// when the item quotes it) and below it the fix, so someone who searched for an error finds
// it at the start of a line. The docs text writes an item as `problem: fix`,
// `"message": fix` or `"message" → fix`.

const SECTION =
	/(<h2 id="common-problems">[\s\S]*?<\/h2>\s*<ul>)([\s\S]*?)(<\/ul>(?:\s*<(?:h2|p|div)\b|\s*<\/div>|$))/g;

/** Where `inner` splits into problem and fix: the first ": " or " → " outside any element. */
function splitAt(inner: string): { at: number; length: number } | undefined {
	let depth = 0;
	for (let i = 0; i < inner.length; i++) {
		const c = inner[i];
		if (c === "<") {
			const end = inner.indexOf(">", i);
			if (end < 0) return undefined;
			const tag = inner.slice(i, end + 1);
			// a nested list ends the item's own text
			if (/^<(ul|ol)\b/.test(tag)) return undefined;
			if (tag.startsWith("</")) depth--;
			else if (!tag.endsWith("/>") && !/^<br\b/.test(tag)) depth++;
			i = end;
			continue;
		}
		if (depth) continue;
		if (inner.startsWith(": ", i)) return { at: i, length: 2 };
		if (inner.startsWith(" → ", i)) return { at: i, length: 3 };
	}
	return undefined;
}

/** One item: the problem in its own line, a quoted message drawn as the bot's message. */
function problemItem(inner: string): string {
	const split = splitAt(inner);
	if (!split) return inner;
	let problem = inner.slice(0, split.at);
	// the fix starts its own line: a sentence, but the bot's name keeps its lower case
	const rest = inner.slice(split.at + split.length);
	const fix = /^inter·punct/.test(rest)
		? rest
		: rest.replace(/^[a-z]/, (c) => c.toUpperCase());
	const quoted = /^&quot;([\s\S]*)&quot;$/.exec(problem);
	if (quoted) problem = `<q class="ip-said">${quoted[1]}</q>`;
	return `<span class="ip-problem">${problem}</span> <span class="ip-fix">${fix}</span>`;
}

/** The page's "Common problems" items, laid out as problem and fix. */
export function problemsLaidOut(html: string): string {
	return html.replace(
		SECTION,
		(_, head: string, items: string, tail: string) =>
			head +
			items.replace(
				/<li>([\s\S]*?)<\/li>/g,
				(__, inner: string) => `<li>${problemItem(inner)}</li>`,
			) +
			tail,
	);
}
