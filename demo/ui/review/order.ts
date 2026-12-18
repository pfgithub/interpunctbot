// The review list's order (page.ts): its strings by area, and in each area by section of
// keys, as the list draws them; Next walks the same order.

/** What the list's order needs of a string (ReviewString). */
export type Listed = { key: string; group: string; section: string };

export type Area<T extends Listed> = {
	group: string;
	/**
	 * its sections in the list's order: the area's own strings ("") first, then each section
	 * of keys in the catalog's order, and the functions and values beside its catalog ("@")
	 * where the first of them is
	 */
	sections: { section: string; strings: T[] }[];
};

/** `items` (in the catalogs' order) by area and section, as the list shows them. */
export function layout<T extends Listed>(items: readonly T[]): Area<T>[] {
	const byArea = new Map<string, Map<string, T[]>>();
	for (const s of items) {
		const sections = byArea.get(s.group) ?? new Map<string, T[]>();
		byArea.set(s.group, sections);
		const k = s.key.includes("@") ? "@" : s.section;
		sections.set(k, [...(sections.get(k) ?? []), s]);
	}
	return [...byArea].map(([group, sections]) => ({
		group,
		sections: [...sections.keys()]
			.sort((a, b) => Number(a !== "") - Number(b !== ""))
			.map((section) => ({ section, strings: sections.get(section)! })),
	}));
}

/**
 * The key after `current` in the list as it shows (its folded areas' strings left out,
 * `open` says which show), going round to the first; undefined when there's no other.
 */
export function nextKey<T extends Listed>(
	areas: readonly Area<T>[],
	open: (area: Area<T>) => boolean,
	current: string | undefined,
): string | undefined {
	const keys = areas
		.filter(open)
		.flatMap((a) => a.sections.flatMap((s) => s.strings.map((x) => x.key)));
	const i = keys.indexOf(current ?? "");
	const next = keys[i + 1] ?? keys[0];
	return next === current ? undefined : next;
}
