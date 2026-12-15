// Paths into the editor's JSON ("components/0/label"): the inspector names parts and their
// values by them.

export type Json = Record<string, unknown>;

/** Whether `x` is a JSON object (not null, not a list). */
export function isRecord(x: unknown): x is Json {
	return x != null && typeof x === "object" && !Array.isArray(x);
}

type Key = string | number;

export function keys(path: string): Key[] {
	return path
		? path.split("/").map((k) => (/^\d+$/.test(k) ? Number(k) : k))
		: [];
}

export function child(o: unknown, k: Key): unknown {
	if (o == null || typeof o !== "object" || !Object.hasOwn(o, k))
		return undefined;
	// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
	return (o as Json)[k];
}

/** The value at `path` under `from`; undefined where the path leaves the JSON. */
export function valueAt(path: string, from: unknown): unknown {
	return keys(path).reduce(child, from);
}

/** The JSON object at `path` under `from`, if that's what is there. */
export function recordAt(path: string, from: unknown): Json | undefined {
	const v = valueAt(path, from);
	return isRecord(v) ? v : undefined;
}

/** The list at `path` under `from`, if that's what is there. */
export function arrayAt(path: string, from: unknown): unknown[] | undefined {
	const v = valueAt(path, from);
	return Array.isArray(v) ? v : undefined;
}
