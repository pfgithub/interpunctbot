// Error reports go to the `error_reports` table, deduplicated per guild by a
// fingerprint of (source, route/kind from the context, error message, top stack
// frame), with a count and first/last seen times. Rows not seen for RETENTION_MS
// are purged. The route/kind is part of it so that different failures with the same
// message and location (e.g. a Discord "Missing Permissions" thrown from the same
// helper while closing a ticket or handling a reaction) stay separate reports.
//
// Privacy: never put message content, user-written text or config values in
// here. `context` only takes ids and route-like strings (see ErrorContext), and
// the error message is truncated.

import crypto from "crypto";
import { deleteInBatches } from "../db/batch-delete";
import { db } from "../db/connection";
import { logger } from "./log";
import { errorReported, retentionDeleted } from "./metrics";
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

type ErrorReportRow = {
	id: number;
	guild_id: string;
	fingerprint: string;
	source: string;
	message: string;
	stack: string;
	context: string;
	count: number;
	first_seen: string;
	last_seen: string;
};

const RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PURGE_INTERVAL_MS = 6 * 60 * 60 * 1000;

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
	const knex = db();
	// update-then-insert (works on every knex/Postgres/SQLite version). If
	// another process inserts the same row in between, the insert hits the
	// unique index and the second attempt updates it.
	for (let attempt = 0; ; attempt++) {
		const updated = await reportsDb()
			.where({ guild_id: row.guild_id, fingerprint: row.fingerprint })
			.update({
				count: knex.raw("?? + 1", ["count"]) as unknown as number,
				last_seen: `${now}`,
				stack: row.stack,
				context: row.context,
			});
		if (updated > 0) return;
		try {
			await reportsDb().insert({
				...row,
				count: 1,
				first_seen: `${now}`,
				last_seen: `${now}`,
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
		const error = (thrown ?? {}) as Partial<Error>;
		const message = truncate(String(error.message ?? thrown), 300);
		const stack = truncate(String(error.stack ?? ""), 4000);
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

		saveReport(
			{
				guild_id: guildId ?? NO_GUILD,
				fingerprint,
				source: truncate(source, 100),
				message,
				stack,
				context: ctx,
			},
			Date.now(),
		).catch((err: unknown) => {
			log.error("saving a report failed", { err });
		});
	} catch (err) {
		log.error("reporting failed", { err });
	}
}

/** Delete reports not seen for ~30 days. */
async function purgeOldErrorReports(now = Date.now()): Promise<number> {
	const deleted = await deleteInBatches("error_reports", (q) =>
		q.where("last_seen", "<", `${now - RETENTION_MS}`),
	);
	retentionDeleted("error_reports", deleted);
	return deleted;
}

let purgeTimer: NodeJS.Timeout | undefined;
/** Purge old reports now and every few hours. Call once per process. */
export function startErrorReportRetention(): void {
	if (purgeTimer) return;
	const purge = () => {
		purgeOldErrorReports()
			.then((n) => {
				if (n > 0) log.info("deleted old reports", { reports: n });
				testEvent({ event: "errorReportsPurged", count: n });
			})
			.catch((e: unknown) =>
				log.error("deleting old reports failed", {
					err: e,
				}),
			);
	};
	purge();
	purgeTimer = setInterval(purge, PURGE_INTERVAL_MS);
	purgeTimer.unref();
}
