// Logging: structured logs to journald.
//
//   log.info("left guild", {guild: id})   →   "left guild guild=123"
//
// One line per event: a fixed message, then key=value fields (values with spaces or quotes
// are JSON-quoted). Fields are ids, names from the code, counts and error messages; never
// message content or anything else a user typed.
//
// Under systemd (stdout connected to the journal: JOURNAL_STREAM names stdout's device and
// inode, the check systemd documents; the variable alone is inherited by children whose
// stdout is a pipe, e.g. the test harness on a systemd-run CI runner) each line starts
// with a syslog priority prefix (`<3>` error, `<4>` warning, `<6>` info, `<7>` debug), which
// journald stores as PRIORITY (`journalctl -u interpunct -p warning`), and carries the
// process as `shard=N` (the bot process index, or "manager" for the launcher). Elsewhere
// (tests, development) the line is printed as it is, to stdout (errors to stderr).

import { fstatSync } from "node:fs";
import { env } from "../env";

type Level = "error" | "warn" | "info" | "debug";
const PRIORITY: Record<Level, number> = {
	error: 3,
	warn: 4,
	info: 6,
	debug: 7,
};

export type LogFields = Record<string, unknown>;

function stdoutIsJournal(): boolean {
	const js = env.journalStream;
	if (!js) return false;
	const [dev, ino] = js.split(":");
	try {
		const st = fstatSync(1, { bigint: true });
		return st.dev.toString() === dev && st.ino.toString() === ino;
	} catch {
		return false;
	}
}
const journal = stdoutIsJournal();
let shardTag = "";

/**
 * Tag every line with this process: the bot process index, or "manager" (only under
 * systemd, where all processes share one journal). The field keeps the name `shard`.
 */
export function setLogShard(shard: number | string): void {
	shardTag = String(shard);
}

function errorText(e: unknown): { text: string; stack?: string } {
	if (e instanceof Error) {
		const code = (e as { code?: unknown }).code;
		const codeText =
			typeof code === "string" || typeof code === "number"
				? ` (code ${code})`
				: "";
		return {
			text:
				(e.name && e.name !== "Error" ? e.name + ": " : "") +
				e.message +
				codeText,
			stack: e.stack?.split("\n").slice(1).join("\n"),
		};
	}
	return { text: String(e) };
}

function value(v: unknown): string {
	const s =
		typeof v === "string"
			? v
			: typeof v === "object" && v != null
				? (JSON.stringify(v) ?? "?")
				: typeof v === "function" || typeof v === "symbol"
					? typeof v
					: String(v);
	return s === "" || /[\s"=\\]/.test(s) ? JSON.stringify(s) : s;
}

/** Format a line (exported for tests). Errors in fields become their message; stacks follow. */
export function formatLine(
	msg: string,
	fields?: LogFields,
): { line: string; stack?: string } {
	let line = msg;
	let stack: string | undefined;
	for (const [k, v] of Object.entries(fields ?? {})) {
		if (v === undefined) continue;
		if (v instanceof Error || k === "err") {
			const e = errorText(v);
			line += ` ${k}=${value(e.text)}`;
			stack ??= e.stack;
		} else {
			line += ` ${k}=${value(v)}`;
		}
	}
	return { line, stack };
}

function write(level: Level, msg: string, fields?: LogFields): void {
	const { line, stack } = formatLine(msg, fields);
	const withStack =
		stack && level !== "info" && level !== "debug"
			? line + "\n" + stack
			: line;
	if (!journal) {
		(level === "error" ? console.error : console.log)(withStack);
		return;
	}
	const p = `<${PRIORITY[level]}>`;
	const tag = shardTag ? ` shard=${shardTag}` : "";
	// journald splits on newlines; prefix every line so stack lines keep the priority
	const lines = withStack.split("\n");
	lines[0] += tag;
	process.stdout.write(lines.map((l) => p + l).join("\n") + "\n");
}

export const log = {
	error: (msg: string, fields?: LogFields): void =>
		write("error", msg, fields),
	warn: (msg: string, fields?: LogFields): void => write("warn", msg, fields),
	info: (msg: string, fields?: LogFields): void => write("info", msg, fields),
	debug: (msg: string, fields?: LogFields): void => {
		if (env.debug) write("debug", msg, fields);
	},
};

/**
 * One short line per command. Never the message content: only ids and the
 * matched command name (or "unknown"/"/slashname").
 */
export function logCommand(
	guild_id: string | undefined,
	channel_id: string | undefined,
	author_id: string | undefined,
	route: string,
): void {
	log.info(
		`[cmd] guild=${guild_id || "DM"} channel=${channel_id ?? "-"} user=${author_id ?? "-"} route=${JSON.stringify(route)}`,
	);
}
