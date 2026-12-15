// Error reports go to the `error_reports` table, deduplicated per guild by a
// fingerprint of (source, route/kind from the context, error message, top stack
// frame), with a count and first/last seen times. Rows not seen for 30 days are
// purged (src/jobs/retention.ts). The route/kind is part of it so that different failures with the same
// message and location (e.g. a Discord "Missing Permissions" thrown from the same
// helper while closing a ticket or handling a reaction) stay separate reports.
//
// Privacy: never put message content, user-written text or config values in
// here. `context` only takes ids and route-like strings (see ErrorContext), and
// the error message is truncated.

import { asError } from "../lib/as-error";
import crypto from "crypto";
import { db } from "../db/connection";
import type { RowOf } from "../db/tables";
import { logger } from "./log";
import { errorReported } from "./bot-metrics";
import { truncate } from "../lib/text";
import { discordErrorCode } from "../lib/discord-errors";
import { testEvent } from "./test-events";

const log = logger("error reports");

/** Only ids and short code-defined strings. No message content, no config values. */
export type ErrorContext = {
	channel_id?: string;
	message_id?: string;
	user_id?: string;
	/** a code-defined route/kind, e.g. a command name or an event kind */
	route?: string;
	kind?: string;
	/** the code shown to the user ("Error code: `…`"), so a report can be found from it */
	error_code?: string;
};

type ErrorReportRow = RowOf<"error_reports">;

/** The guild_id of a report from outside any server: a DM, or work for no server. */
const NO_GUILD = "0";

const reportsDb = () => db()<ErrorReportRow, ErrorReportRow[]>("error_reports");

// "    at fn (/nix/store/…/built/src/x.js:1:2)" -> "at fn (x.js:1:2)", so the
// fingerprint doesn't change with the install path.
function topFrame(stack: string): string {
	const line = stack.split("\n").find((l) => /^\s*at /.test(l)) ?? "";
	return line.trim().replace(/(?:file:\/\/)?[^\s()]*[/\\]/g, "");
}

function cleanContext(context: ErrorContext): string {
	const res: Record<string, string> = {};
	for (const key of [
		"channel_id",
		"message_id",
		"user_id",
		"route",
		"kind",
		"error_code",
	] as const) {
		const v = context[key];
		if (v != null) res[key] = truncate(String(v), 100);
	}
	return JSON.stringify(res);
}

async function saveReport(
	row: Omit<ErrorReportRow, "id" | "count" | "first_seen" | "last_seen">,
	now: number,
): Promise<void> {
	// update-then-insert (works on every knex/Postgres/SQLite version). If
	// another process inserts the same row in between, the insert hits the
	// unique index and the second attempt updates it.
	for (let attempt = 0; ; attempt++) {
		const updated = await reportsDb()
			.where({ guild_id: row.guild_id, fingerprint: row.fingerprint })
			.update({
				last_seen: now,
				stack: row.stack,
				context: row.context,
			})
			.increment("count", 1);
		if (updated > 0) return;
		try {
			await reportsDb().insert({
				...row,
				count: 1,
				first_seen: now,
				last_seen: now,
			});
			return;
		} catch (e) {
			if (attempt >= 1) throw e;
		}
	}
}

/**
 * The dedup key of a report. Ids in the context (channel, message, user, error code) are
 * left out on purpose: they differ for every occurrence of the same bug.
 */
export function errorFingerprint(
	source: string,
	message: string,
	stack: string,
	context: ErrorContext,
): string {
	return crypto
		.createHash("sha256")
		.update(
			JSON.stringify([
				source,
				context.route ?? null,
				context.kind ?? null,
				message,
				topFrame(stack),
			]),
		)
		.digest("hex");
}

/**
 * Logs an error, counts it and stores it as a report. `guildId` is the server it happened
 * in, undefined outside any.
 */
export function reportError(
	guildId: string | undefined,
	source: string,
	thrown: unknown,
	context: ErrorContext = {},
): void {
	try {
		// a value that isn't an Error is described (its JSON), with no stack of its own
		const error = asError(thrown);
		const message = truncate(error.message, 300);
		const stack =
			thrown instanceof Error ? truncate(error.stack ?? "", 4000) : "";
		const code = discordErrorCode(thrown);
		const fingerprint = errorFingerprint(source, message, stack, context);
		const ctx = cleanContext(context);

		errorReported(source);
		log.error("reported", {
			source,
			guild: guildId,
			code,
			err: thrown instanceof Error ? thrown : truncate(message, 120),
			context: ctx,
		});

		const row = {
			guild_id: guildId ?? NO_GUILD,
			fingerprint,
			source: truncate(source, 100),
			message,
			stack,
			context: ctx,
		};
		saveReport(row, Date.now()).then(
			() =>
				testEvent({
					event: "errorReportSaved",
					guild: row.guild_id,
					source: row.source,
				}),
			(err: unknown) => {
				log.error("saving a report failed", { err });
			},
		);
	} catch (err) {
		log.error("reporting failed", { err });
	}
}
