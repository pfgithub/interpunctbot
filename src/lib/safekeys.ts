// Lookups keyed by user-controlled text ("__proto__", "constructor", "toString"…)
// must not reach Object.prototype. Use a Map, a null-prototype object
// (nullProto), or check ownership (ownGet / hasOwn).

/** A plain object with no prototype, optionally filled from `init`'s own entries. */
export function nullProto<T extends object>(init?: T): T {
	const res = Object.create(null) as T;
	if (init) {
		for (const [k, v] of Object.entries(init)) {
			// defineProperty: a "__proto__" key stays an ordinary own property
			Object.defineProperty(res, k, {
				value: v,
				writable: true,
				enumerable: true,
				configurable: true,
			});
		}
	}
	return res;
}

/** obj[key] if it's an own property, else undefined. */
export function ownGet<T>(
	obj: { [key: string]: T },
	key: string,
): T | undefined {
	// eslint-disable-next-line local/no-proto-key-lookup -- guarded by hasOwn
	return Object.hasOwn(obj, key) ? obj[key] : undefined;
}

const PROTOTYPE_KEYS = new Set([
	"__proto__",
	"prototype",
	// constructor, toString, valueOf, hasOwnProperty, __defineGetter__, …
	...Object.getOwnPropertyNames(Object.prototype),
]);

/**
 * Names like "__proto__", "constructor" or "toString": refused as names for
 * things users create (custom commands, lists, quickrank names), so they can
 * never shadow or reach Object.prototype in code that stores them.
 */
export function isPrototypeKey(name: string): boolean {
	return PROTOTYPE_KEYS.has(name);
}

/**
 * An object's own keys, typed as its key type: for objects written in code (tables, name
 * lists), whose keys are known. Object.keys says string, since an object may have more
 * keys than its type names.
 */
export function keysOf<T extends object>(o: T): (keyof T & string)[] {
	return Object.keys(o) as (keyof T & string)[];
}
