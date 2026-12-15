// Discord permission bitfields.

/**
 * Whether `perms` has every bit of `flags`; undefined when the permissions aren't known
 * (the caller decides what unknown means: most try anyway).
 */
export function hasPermissions(
	perms: bigint | undefined,
	flags: bigint,
): boolean | undefined {
	return perms === undefined ? undefined : (perms & flags) === flags;
}
