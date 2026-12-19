// The closest of a few names to what someone typed, for "Did you mean …?".

/**
 * The optimal string alignment distance between `a` and `b`: insertions, deletions,
 * substitutions, and swaps of two letters next to each other each count one.
 */
export function editDistance(a: string, b: string): number {
	const rows: number[][] = [];
	for (let i = 0; i <= a.length; i++) {
		const row: number[] = [i];
		for (let j = 1; j <= b.length; j++) {
			if (i === 0) {
				row.push(j);
				continue;
			}
			const prev = rows[i - 1]!;
			const cost = a[i - 1] === b[j - 1] ? 0 : 1;
			let d = Math.min(
				prev[j]! + 1,
				row[j - 1]! + 1,
				prev[j - 1]! + cost,
			);
			if (
				i > 1 &&
				j > 1 &&
				a[i - 1] === b[j - 2] &&
				a[i - 2] === b[j - 1]
			)
				d = Math.min(d, rows[i - 2]![j - 2]! + 1);
			row.push(d);
		}
		rows.push(row);
	}
	return rows[a.length]![b.length]!;
}

/**
 * The name in `names` closest to `typed` (case ignored), if one is close enough to be what
 * was meant: one change for a short name, about one in three letters for a longer one. The
 * first of equally close names wins.
 */
export function closestName(
	typed: string,
	names: Iterable<string>,
): string | undefined {
	const t = typed.toLowerCase();
	let best: { name: string; distance: number } | undefined;
	for (const name of names) {
		const n = name.toLowerCase();
		if (n === t) return name;
		const most = Math.max(1, Math.floor(Math.min(t.length, n.length) / 3));
		const distance = editDistance(t, n);
		if (distance > most) continue;
		if (!best || distance < best.distance) best = { name, distance };
	}
	return best?.name;
}
