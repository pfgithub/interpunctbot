// The website's redirects (redirects.json), split into what each part of the site does with
// them. Read by astro.config.mjs (pages), src/pages/404.astro (prefixes) and
// scripts/check-links.mjs (both). The "//" key is the file's comment.
import table from "./redirects.json" with { type: "json" };

const rules = Object.entries(table).filter(([from]) => from !== "//");

/** "/path" → where it goes: Astro generates a redirect page at /path/ for each. */
export const pages = Object.fromEntries(
	rules.filter(([from]) => !from.endsWith("/*")),
);

/**
 * "/path/" → where everything below it goes ("/path/*" in the file). Nothing is generated:
 * GitHub Pages serves 404.html for those paths, and its script redirects.
 */
export const prefixes = Object.fromEntries(
	rules
		.filter(([from]) => from.endsWith("/*"))
		.map(([from, to]) => [from.slice(0, -1), to]),
);
