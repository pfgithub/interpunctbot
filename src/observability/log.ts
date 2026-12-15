// Logging: one line per event, to journald.
//
//   const log = logger("slash commands");
//   log.info("added", { command: "help" })   →   "<6>slash commands: added command=help process=0"
//
// A line is "area: event", then key=value fields:
//   - area: what the module is about, a few lowercase words, one logger per module
//     ("slash commands", "guild data", "edge proxy").
//   - event: what happened, lowercase, no values in it ("ready", "joined", "delete failed").
//     Values go in fields, so the same event always reads the same.
//   - fields: ids by what they are (guild, channel, user, message, role, shard), `err` for an
//     error (its message on the line, its stack after it at warn and error), counts and
//     names from the code, units in the name (`wait_ms`, `age_days`). Never message content
//     or anything else a user typed. Values with spaces, quotes or `=` are JSON-quoted.
//
// Levels:
//   - error: something is broken and needs someone to look (a bug, lost work or data).
//   - warn: something failed and was handled (Discord refused, a retry, a fallback); worth a
//     look when it keeps happening.
//   - info: what the bot did that changes its state or the world: start, ready, stop,
//     servers joined and left, commands synced, data deleted.
//   - debug: detail for debugging, printed only with INTERPUNCT_DEBUG.
//
// Every line goes to stdout in journald's format: a syslog priority prefix (`<3>` error, `<4>`
// warning, `<6>` info, `<7>` debug), which journald stores as PRIORITY (`journalctl -u
// interpunct -p warning`), and the process as `process=N` (the bot process index, or
// "launcher"): all of them share one journal. Tests and development see the same lines.
// (journald's native protocol would make fields real journal fields, but it needs a Unix
// datagram socket, which Node doesn't have; `journalctl -u interpunct -g 'guild=123'` finds
// a field.)

import { env } from "../env";

type Level = "error" | "warn" | "info" | "debug";
const PRIORITY: Record<Level, number> = {
	error: 3,
	warn: 4,
	info: 6,
	debug: 7,
};

export type LogFields = Record<string, unknown>;

export type Logger = Record<Level, (event: string, fields?: LogFields) => void>;

/** The logger of one area: its lines read "area: event fields…". */
export function logger(area: string): Logger {
	const line =
		(level: Level) =>
		(event: string, fields?: LogFields): void => {
			if (level !== "debug" || env.debug)
				write(level, `${area}: ${event}`, fields);
		};
	return {
		error: line("error"),
		warn: line("warn"),
		info: line("info"),
		debug: line("debug"),
	};
}

let processName = "";

/** Tag every journal line with this process: the bot process index, or "launcher". */
export function setLogProcess(name: string): void {
	processName = name;
}

const commandLog = logger("commands");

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
	commandLog.info("run", fields);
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

function write(level: Level, msg: string, fields?: LogFields): void {
	const { line, stack } = formatLine(msg, fields);
	const text =
		stack && (level === "error" || level === "warn")
			? line + "\n" + stack
			: line;
	process.stdout.write(journalText(level, text, processName));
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
	// a thrown object or value that isn't an Error: its JSON, as other fields
	return { text: valueText(e) };
}

/** A field's value: as it is, or JSON-quoted when empty or holding spaces, quotes, `=` or `\`. */
function value(v: unknown): string {
	const s = valueText(v);
	return s === "" || /[\s"=\\]/.test(s) ? JSON.stringify(s) : s;
}
function valueText(v: unknown): string {
	if (typeof v === "string") return v;
	if (typeof v === "object" && v != null) {
		try {
			return JSON.stringify(v) ?? "?";
		} catch {
			// a cycle, a bigint inside, or a toJSON that throws: a log line never throws
			return Object.prototype.toString.call(v);
		}
	}
	if (typeof v === "function" || typeof v === "symbol") return typeof v;
	return String(v);
}
