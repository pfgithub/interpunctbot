// Paths into the editor's JSON ("components/0/label"): the inspector names parts and their
// values by them.

export type Json = Record<string, unknown>;

type Key = string | number;

export function keys(path: string): Key[] {
	return path
		? path.split("/").map((k) => (/^\d+$/.test(k) ? Number(k) : k))
		: [];
}

export function child(o: unknown, k: Key): unknown {
	return o != null && typeof o === "object" && Object.hasOwn(o, k)
		? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
			(o as Json)[k]
		: undefined;
}

/** The value at `path` under `from`; undefined where the path leaves the JSON. */
export function valueAt(path: string, from: unknown): unknown {
	return keys(path).reduce(child, from);
}
