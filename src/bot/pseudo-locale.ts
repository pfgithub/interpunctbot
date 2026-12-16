// The tests' pseudo-locale (INTERPUNCT_TEST_PSEUDO_LOCALE): English with every text of the
// catalog in ⟦ ⟧, a function's result included, so a test can find words the bot shows that
// don't come from a catalog (tests/scenarios/pseudo-locale.test.ts).

import { Text, type Catalog } from "./framework";

/** `catalog` with each of its texts in ⟦ ⟧. */
export function pseudoCatalog(catalog: Catalog): Catalog {
	return wrap(catalog) as Catalog;
}

function wrap(value: unknown): unknown {
	if (typeof value === "string") return `⟦${value}⟧`;
	if (value instanceof Text)
		// eslint-disable-next-line local/no-unlocalized-text -- the catalog's own text, marked
		return new Text(`⟦${value.markdown}⟧`, value.pings);
	if (typeof value === "function") {
		const f = value as (...args: unknown[]) => unknown;
		return (...args: unknown[]) => wrap(f(...args));
	}
	if (Array.isArray(value)) return value.map(wrap);
	if (typeof value === "object" && value)
		return Object.fromEntries(
			Object.entries(value).map(([key, v]) => [key, wrap(v)]),
		);
	return value;
}
