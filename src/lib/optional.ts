// Leaving a key out of an object when its value is unset.

/**
 * `{ [key]: value }`, or `{}` when `value` is undefined: spread into an object literal, an
 * unset value leaves the key out instead of writing it as undefined (Discord's JSON, a
 * stored row, an equality check would see the key).
 */
export function optional<K extends string, V>(
	key: K,
	value: V | undefined,
): { [P in K]?: V } {
	return (value === undefined ? {} : { [key]: value }) as { [P in K]?: V };
}
