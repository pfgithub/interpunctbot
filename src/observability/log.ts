// Logging: structured logs to journald.
//
//   log.info("left guild", {guild: id})   →   "left guild guild=123"
//
// One line per event: a fixed message, then key=value fields (values with spaces or quotes
// are JSON-quoted). Fields are ids, names from the code, counts and error messages; never
// message content or anything else a user typed.
//
// Under systemd (stdout is the journal stream JOURNAL_STREAM names; the variable alone is
// inherited by children whose stdout is a pipe, e.g. the test harness on a systemd-run CI
// runner) each line starts with a syslog priority prefix (`<3>` error, `<4>` warning, `<6>`
// info, `<7>` debug), which journald stores as PRIORITY (`journalctl -u interpunct -p
// warning`), and carries the process as `process=N` (the bot process index, or "launcher"):
// all of them share one journal. Elsewhere (tests, development) the line is printed as it
// is, to stdout (errors to stderr).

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

export const log = {
	error: (msg: string, fields?: LogFields): void =>
		write("error", msg, fields),
	warn: (msg: string, fields?: LogFields): void => write("warn", msg, fields),
	info: (msg: string, fields?: LogFields): void => write("info", msg, fields),
	debug: (msg: string, fields?: LogFields): void => {
		if (env.debug) write("debug", msg, fields);
	},
};

let processName = "";

/** Tag every journal line with this process: the bot process index, or "launcher". */
export function setLogProcess(name: string): void {
	processName = name;
}

/**
 * One short line per command: ids and the matched command ("help", "/slash path",
 * "unknown"), never the message content. `guild` is absent in DMs.
 */
export function logCommand(fields: {
	guild: string | undefined;
	channel: string | undefined;
	user: string | undefined;
	command: string;
}): void {
	log.info("[cmd]", fields);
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

/**
 * The text journald gets for a line: every line of it (stack lines too, as journald splits on
 * newlines) with the level's priority prefix, and the process on the first.
 */
export function journalText(
	level: Level,
	text: string,
	process: string,
): string {
	const lines = text.split("\n");
	if (process) lines[0] += ` process=${process}`;
	return lines.map((l) => `<${PRIORITY[level]}>${l}`).join("\n") + "\n";
}

/** Whether stdout is the journal stream; checked on the first line written. */
let stdoutIsJournal: boolean | undefined;
function toJournal(): boolean {
	return (stdoutIsJournal ??= isJournalStream(env.journalStream));
}
function isJournalStream(
	stream: { device: string; inode: string } | undefined,
): boolean {
	if (!stream) return false;
	try {
		const st = fstatSync(1, { bigint: true });
		return (
			st.dev.toString() === stream.device &&
			st.ino.toString() === stream.inode
		);
	} catch {
		// stdout closed or not a file descriptor we can stat: not the journal
		return false;
	}
}

function write(level: Level, msg: string, fields?: LogFields): void {
	const { line, stack } = formatLine(msg, fields);
	const text =
		stack && (level === "error" || level === "warn")
			? line + "\n" + stack
			: line;
	if (toJournal())
		process.stdout.write(journalText(level, text, processName));
	else (level === "error" ? console.error : console.log)(text);
}

function errorText(e: unknown): { text: string; stack?: string } {
	if (e instanceof Error) {
		const code = "code" in e ? e.code : undefined;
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

/** A field's value: as it is, or JSON-quoted when empty or holding spaces, quotes, `=` or `\`. */
function value(v: unknown): string {
	const s = valueText(v);
	return s === "" || /[\s"=\\]/.test(s) ? JSON.stringify(s) : s;
}
function valueText(v: unknown): string {
	if (typeof v === "string") return v;
	if (typeof v === "object" && v != null) return JSON.stringify(v) ?? "?";
	if (typeof v === "function" || typeof v === "symbol") return typeof v;
	return String(v);
}
