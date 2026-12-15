// How Discord orders a server's roles.

/** A role, as far as its order goes. */
export type Positioned = { id: string; position: number };

/**
 * Positive if `a` is higher: by position, then the older role (lower id) is higher, as
 * Discord breaks ties.
 */
export function comparePositions(a: Positioned, b: Positioned): number {
	if (a.position !== b.position) return a.position - b.position;
	const [x, y] = [BigInt(a.id), BigInt(b.id)];
	return x === y ? 0 : x < y ? 1 : -1;
}

/** The roles, highest first. */
export function highestFirst<R extends Positioned>(roles: readonly R[]): R[] {
	return [...roles].sort((a, b) => comparePositions(b, a));
}
