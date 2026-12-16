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

/** Sets (or, for undefined, deletes) the value at `path` under `from`, making objects on
 * the way. */
export function put(from: unknown, path: string, value: unknown): void {
	const ks = keys(path);
	const last = ks.at(-1);
	if (last === undefined) return;
	let o: unknown = from;
	for (const k of ks.slice(0, -1)) {
		let next = child(o, k);
		if (!isRecord(next) && !Array.isArray(next)) {
			next = {};
			setKey(o, k, next);
		}
		o = next;
	}
	setKey(o, last, value);
}

/** Sets (or, for undefined, deletes) one key of an object or index of a list. */
function setKey(o: unknown, k: string | number, value: unknown): void {
	// a list's emptied slot serialises as null either way
	if (Array.isArray(o) && typeof k === "number") o[k] = value;
	else if (isRecord(o)) {
		if (value === undefined) delete o[k];
		else o[k] = value;
	}
}

/** The part a selection edits: the title and content are fields of the document itself. */
export function nodePath(path: string): string {
	return path === "title" || path === "content" ? "" : path;
}

/** The list a part is in, and where. */
export function placeOf(
	path: string,
): { list: string; index: number } | undefined {
	const ks = keys(path);
	const last = ks.at(-1);
	return typeof last === "number"
		? { list: ks.slice(0, -1).join("/"), index: last }
		: undefined;
}

/** `parts` as one path, leaving out empty ones. */
export function join(...parts: (string | number)[]): string {
	return parts.filter((p) => p !== "").join("/");
}

/** The parts a path goes through, from the document: what the breadcrumbs show. */
export function ancestors(path: string): string[] {
	const out = [""];
	if (path === "title" || path === "content") return [...out, path];
	let at = "";
	for (const k of keys(path)) {
		at = join(at, k);
		if (typeof k === "number" || k === "accessory" || k === "component")
			out.push(at);
	}
	return out;
}

/** The part `path` is edited with: its nearest part above it (null for the document). */
export function parentOf(path: string): string | null {
	if (path === "") return null;
	const a = ancestors(path);
	// a label's input is edited with its label
	return a.at(-2) ?? "";
}
