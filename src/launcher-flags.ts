// The node flags the launcher (src/launcher.ts) starts its bot processes with.

/**
 * Bot processes get no __proto__ accessor and no code generation from strings (defence in
 * depth; the bot must keep working under both). They also get the launcher's other node flags
 * (--permission, …), except the right to start processes, which only the launcher needs, and
 * --inspect. --disallow-code-generation-from-strings only if the launcher has it
 * (nix/module.nix sets it): better-sqlite3 builds row objects with new Function, so SQLite
 * (tests, development) can't run with it, Postgres can.
 */
export function botProcessFlags(launcherFlags: readonly string[]): string[] {
	return [
		"--disable-proto=delete",
		...launcherFlags.filter(
			(arg) =>
				!arg.startsWith("--inspect") &&
				arg !== "--allow-child-process" &&
				!arg.startsWith("--disable-proto"),
		),
	];
}
