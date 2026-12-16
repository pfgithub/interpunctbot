// Reading JSON the bot stored (settings columns, timed events, panels) as the shape the code
// expects, instead of `JSON.parse(…) as T`: old or hand-edited data that doesn't fit is
// found here, at the database boundary, not later as a wrongly typed object.
//
// A check is forgiving where it can be: an item of a list or an entry of a map that doesn't
// fit is left out (the rest of the setting still works), and so is an optional field that
// doesn't fit. A value whose required parts don't fit isn't read at all: the caller's
// default is used. Either way the problem is reported (paths only, never the values).

import { ownGet } from "../lib/safekeys";
import type { ChannelId, MessageId, RoleId, UserId } from "../lib/snowflake";
import { reportError } from "../observability/report-error";
import GuildRow, { type GuildColumn, type NotPromise } from "./guild-row";
import { isRecord } from "../lib/is-record";

/** The value as T, or undefined if it doesn't fit; `problems` gets what was left out. */
export type Check<T> = (
	value: unknown,
	path: string,
	problems: string[],
) => T | undefined;

/** The type a check reads: a stored shape's TypeScript type comes from its check. */
export type Infer<C> = C extends Check<infer T> ? T : never;

/** an intersection shown as one object type */
type Flat<T> = { [K in keyof T]: T[K] } & {};

function simple<T>(test: (v: unknown) => v is T, what: string): Check<T> {
	return (v, path, problems) => {
		if (test(v)) return v;
		problems.push(`${path}: not ${what}`);
		return undefined;
	};
}

export const string = simple(
	(v): v is string => typeof v === "string",
	"a string",
);
export const number = simple(
	(v): v is number => typeof v === "number" && Number.isFinite(v),
	"a number",
);
export const boolean = simple(
	(v): v is boolean => typeof v === "boolean",
	"a boolean",
);
/**
 * A stored Discord id of one kind (src/lib/snowflake.ts): a string, as `string` checks it;
 * where stored ids enter the code, they're branded.
 */
const id = <I extends string>() =>
	simple((v): v is I => typeof v === "string", "a string");
export const snowflake = {
	channel: id<ChannelId>(),
	user: id<UserId>(),
	role: id<RoleId>(),
	message: id<MessageId>(),
};
/** Anything (checked where it's used, like a design). */
export const unknown: Check<unknown> = (v) => v;

/**
 * A field that must not be there: as an optional field of one form of a union (oneOf), it
 * tells that form apart from another that has the field (`object` keeps fields it doesn't
 * list, so without it a value of the other form, whose field doesn't fit, would pass as
 * this one).
 */
export const absent: Check<undefined> = (v, path, problems) => {
	problems.push(`${path}: not expected here`);
	return undefined;
};

export function literal<const L extends string | number | boolean>(
	value: L,
): Check<L> {
	return simple((v): v is L => v === value, JSON.stringify(value));
}

/** A list: the items that fit (the others are left out). */
export function arrayOf<T>(item: Check<T>): Check<T[]> {
	return (v, path, problems) => {
		if (!Array.isArray(v)) {
			problems.push(`${path}: not a list`);
			return undefined;
		}
		return v.flatMap((x, i) => {
			const ok = item(x, `${path}[${i}]`, problems);
			return ok === undefined ? [] : [ok];
		});
	};
}

/** A map by user or Discord ids: the entries that fit, in a null-prototype object. */
export function recordOf<T>(entry: Check<T>): Check<Record<string, T>> {
	return (v, path, problems) => {
		if (!isRecord(v)) {
			problems.push(`${path}: not an object`);
			return undefined;
		}
		const out = Object.create(null) as Record<string, T>;
		for (const [key, x] of Object.entries(v)) {
			const ok = entry(x, `${path}[…]`, problems);
			if (ok !== undefined) out[key] = ok;
		}
		return out;
	};
}

type Fields = Record<string, Check<unknown>>;
/** no optional fields: `{}` on purpose (OptionalOut makes it `unknown`) */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
type NoFields = {};
type Out<F extends Fields> = {
	[K in keyof F]: F[K] extends Check<infer T> ? T : never;
};
/** the optional fields' types (none: unknown, which leaves the required ones as they are) */
type OptionalOut<F extends Fields> = [keyof F] extends [never]
	? unknown
	: Partial<Out<F>>;

/**
 * An object with these `required` fields and these `optional` ones (an optional field
 * that doesn't fit is left out). Fields not listed are kept as they are.
 */
export function object<R extends Fields, O extends Fields = NoFields>(
	required: R,
	optional?: O,
): Check<Flat<Out<R> & OptionalOut<O>>> {
	return (v, path, problems) => {
		if (!isRecord(v)) {
			problems.push(`${path}: not an object`);
			return undefined;
		}
		const out: Record<string, unknown> = { ...v };
		for (const [key, check] of Object.entries(required)) {
			const ok = check(ownGet(v, key), `${path}.${key}`, problems);
			if (ok === undefined) return undefined;
			out[key] = ok;
		}
		for (const [key, check] of Object.entries(optional ?? {})) {
			const field = ownGet(v, key);
			if (field == null) {
				delete out[key];
				continue;
			}
			const ok = check(field, `${path}.${key}`, problems);
			if (ok === undefined) delete out[key];
			else out[key] = ok;
		}
		return out as Flat<Out<R> & OptionalOut<O>>;
	};
}

/** `check`, or `fallback()` where the value is unset (a field older data doesn't have). */
export function orElse<T>(check: Check<T>, fallback: () => T): Check<T> {
	return (v, path, problems) =>
		v == null ? fallback() : check(v, path, problems);
}

/**
 * The first of `checks` that fits, with the problems it found (fields it left out); if none
 * fits, only "none of its forms".
 */
export function oneOf<C extends Check<unknown>[]>(
	...checks: C
): Check<C[number] extends Check<infer T> ? T : never> {
	return (v, path, problems) => {
		for (const check of checks) {
			const mine: string[] = [];
			const ok = check(v, path, mine);
			if (ok !== undefined) {
				problems.push(...mine);
				return ok as never;
			}
		}
		problems.push(`${path}: none of its forms`);
		return undefined;
	};
}

/** what was reported already: a setting read on every message is reported once a process */
const reported = new Set<string>();
/** Past this many, `reported` starts over (a report again now and then beats unbounded memory). */
const MAX_REPORTED = 10_000;
function report(guildId: string | undefined, message: string): void {
	const key = (guildId ?? "") + " " + message;
	if (reported.has(key)) return;
	if (reported.size > MAX_REPORTED) reported.clear();
	reported.add(key);
	reportError(guildId, "stored-json", new Error(message));
}

/** How readStored answers a value it can't use, and how it reports it. */
export type ReadOptions<T> = {
	/** the value when it's unset, unreadable or doesn't fit */
	fallback: T;
	/** names it in error reports, like "guilds.autodelete" */
	where: string;
	/** the server whose value it is, for the report (unset: none) */
	guildId?: string;
};

/**
 * A stored JSON value (SQLite returns the text, Postgres already parsed it) checked against
 * `check`; the fallback if it's unset, unreadable or doesn't fit, which is reported once a
 * process.
 */
export function readStored<T>(
	stored: unknown,
	check: Check<T>,
	{ fallback, where, guildId }: ReadOptions<T>,
): T {
	if (stored == null || stored === "") return fallback;
	let value: unknown = stored;
	if (typeof stored === "string") {
		try {
			value = JSON.parse(stored);
		} catch {
			// not the value, nor the parser's message (which quotes it)
			report(
				guildId,
				`${where}: malformed JSON (${stored.length} chars)`,
			);
			return fallback;
		}
	}
	const problems: string[] = [];
	const ok = check(value, where, problems);
	if (problems.length)
		report(
			guildId,
			`${where} doesn't fit: ${problems.slice(0, 5).join("; ")}${problems.length > 5 ? ` (and ${problems.length - 5} more)` : ""}`,
		);
	return ok ?? fallback;
}

/** What a stored text may ping (lib/allowed-mentions.ts AllowedMentions). */
export const allowedMentions = object({
	parse: arrayOf(literal("everyone")),
	users: arrayOf(string),
	roles: arrayOf(string),
});

/** A message's channel and id. */
export const messageRef = object({
	channel: snowflake.channel,
	message: snowflake.message,
});

/**
 * A JSON setting in the guild's row (GuildRow): its column, its shape and its default, the
 * one place each is written. `load` reads it, `update` changes it in one locked change
 * (GuildRow.updateJson), `save` replaces it (undefined unsets it).
 */
export function jsonSetting<T>(
	column: GuildColumn,
	check: Check<T>,
	fallback: () => NoInfer<T>,
) {
	const read = (stored: unknown, guildId: string): T =>
		readStored(stored, check, {
			fallback: fallback(),
			where: `guilds.${column}`,
			guildId,
		});
	return {
		read,
		async load(guildId: string): Promise<T> {
			return read(await new GuildRow(guildId).load(column), guildId);
		},
		update<R>(
			guildId: string,
			change: (value: T) => NotPromise<R>,
		): Promise<R> {
			return new GuildRow(guildId).updateJson(
				column,
				(stored) => read(stored, guildId),
				change,
			);
		},
		save(guildId: string, value: T | undefined): Promise<void> {
			return new GuildRow(guildId).saveJson(column, value);
		},
	};
}
