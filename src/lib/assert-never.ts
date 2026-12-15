/** For the cases a switch can't reach: a type error if one can, a throw if it happens anyway. */
export function assertNever(value: never): never {
	throw new Error("Never! " + JSON.stringify(value));
}
