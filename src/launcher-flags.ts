// The node flags the launcher (src/launcher.ts) starts its bot processes with.

/**
 * The launcher's own flags (nix/node-flags.json's `bot` and `launcher`, and the module's
 * permission model), so --disable-proto=delete and, on Postgres,
 * --disallow-code-generation-from-strings; without the right to start processes, which only the
 * launcher needs, and without --inspect.
 */
export function botProcessFlags(launcherFlags: readonly string[]): string[] {
	return launcherFlags.filter(
		(arg) =>
			!arg.startsWith("--inspect") && arg !== "--allow-child-process",
	);
}
