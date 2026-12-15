// A guild's row in `guilds`: its settings, one column per setting, with a process-wide cache
// of the columns read most. Only the row: what a column holds, its default and its old
// shapes are the owning feature's (its storage.ts).

import type { Knex } from "knex";
import { db } from "./connection";
import { keysOf } from "../lib/safekeys";
import { TABLES, tableList, type RowOf } from "./tables";

/** The columns of `guilds` (db/tables.ts). */
export type GuildColumns = RowOf<"guilds">;
export type GuildColumn = Exclude<keyof GuildColumns, "id">;

/** The prefix of a server that hasn't set one (and of text commands in DMs). */
export const DEFAULT_PREFIX = "ip!";
type Cached = { [key in keyof GuildColumns]?: GuildColumns[key] };

const cache: Map<string, Cached> = new Map();
/** guild id → its row being loaded (loadRow) */
const loading = new Map<string, Promise<GuildColumns>>();
/**
 * Drops the guild's entry. An instance made before may hold the old row: it keeps the old
 * entry, which isn't the cache any more, so what it writes there is never read (`cached`).
 */
function dropCache(guildId: string): void {
	cache.delete(guildId);
	loading.delete(guildId);
}

/** Columns kept in the process-wide cache once read; the others come from the row each instance loads. */
const shouldCache: { [column in GuildColumn]?: true } = {
	prefix: true,
	logging: true,
	autodelete: true,
	quickrank: true,
	manage_bot_role: true,
	pinbottom: true,
	ticket: true,
	// the welcome and goodbye messages, read on every member join and leave
	member_messages: true,
};

/** R, unless it's a promise (then never: the callback must not be async). */
export type NotPromise<R> = R extends PromiseLike<unknown> ? never : R;

/**
 * One guild's row in `guilds`, with a process-wide cache of the `shouldCache` columns. An
 * instance lives for one handler; it loads the row once.
 *
 * A handler still running when the guild's data is deleted (at least 10 minutes after the
 * bot was removed, src/db/guild-deletion.ts) can write into a row that is gone. On an instance
 * that hadn't loaded the row, `save` and `updateJson` create it again with that one column
 * (until the next removal deletes it). On one that had, `save` changes nothing, and
 * `updateJson` throws: its caller's error report is an `error_reports` row (ids only, purged
 * after 30 days).
 */
/** The JSON columns of `guilds` (tables.ts). */
const JSON_COLUMNS = keysOf(TABLES.guilds.columns).filter((c) =>
	TABLES.guilds.columns[c].startsWith("json"),
);

/**
 * A row read from the database as GuildRow keeps it: each JSON column as its text, on
 * either database (SQLite returns the text, Postgres the parsed value, and a saved value is
 * its text), so the cache holds one shape.
 */
function storedShape(row: GuildColumns): GuildColumns {
	const columns: { [column: string]: unknown } = row;
	for (const c of JSON_COLUMNS) {
		const v = columns[c];
		if (v != null && typeof v !== "string") columns[c] = JSON.stringify(v);
	}
	return row;
}

export default class GuildRow {
	readonly guild: string;
	private data?: GuildColumns;
	/**
	 * The guild's entry in the process cache when this instance was made; for an instance
	 * made before the guild was forgotten, the old entry, which nothing reads any more.
	 */
	private readonly cached: Cached;
	/**
	 * Drop what this process cached for a guild. Called when the bot leaves or joins it: its
	 * data may be deleted meanwhile by another process (the pending-deletion sweep runs in
	 * process 0), and a re-invited guild must be read from the database again. Instances made
	 * before this don't write the cache any more.
	 */
	static forget(guildId: string): void {
		dropCache(guildId);
	}
	constructor(guildId: string) {
		this.guild = guildId;
		let entry = cache.get(guildId);
		if (!entry) cache.set(guildId, (entry = {}));
		this.cached = entry;
	}
	/**
	 * The bot was removed from the guild: delete everything stored for it (see the privacy
	 * policy). `onlyIf` runs first in the same transaction; if it returns false nothing is
	 * deleted and this returns false.
	 */
	async deleteAllData(
		onlyIf?: (trx: Knex.Transaction) => Promise<boolean>,
	): Promise<boolean> {
		dropCache(this.guild);
		const guild = this.guild;
		const deleted = await db().transaction(async (trx) => {
			if (onlyIf && !(await onlyIf(trx))) return false;
			for (const { name, serverColumn } of tableList())
				if (serverColumn)
					await trx(name)
						.where({ [serverColumn]: guild })
						.del();
			return true;
		});
		// a load that ran during the transaction may have cached the old row
		dropCache(this.guild);
		return deleted;
	}
	/** The guild's row, loaded once per instance (and created if it doesn't exist yet). */
	async loadRow(): Promise<GuildColumns> {
		if (this.data) {
			return this.data;
		}
		// Several handlers of one message (the command path and the raw-event autodelete
		// rules) load the same guild's row: share one load while it's in flight.
		let pending = loading.get(this.guild);
		if (!pending) {
			const load: Promise<GuildColumns> = this.selectOrInsert().finally(
				() => {
					if (loading.get(this.guild) === load)
						loading.delete(this.guild);
				},
			);
			loading.set(this.guild, (pending = load));
		}
		this.data = await pending;
		return this.data;
	}
	private async selectOrInsert(): Promise<GuildColumns> {
		const select = async () => {
			const [row] = (await db()("guilds").where({
				id: this.guild,
			})) as GuildColumns[];
			return row && storedShape(row);
		};
		let data = await select();
		if (!data) {
			// Several handlers can load a new guild at once: the insert ignores a row that
			// exists (a plain one would fail with a duplicate key on Postgres), then the row is
			// read back, whoever created it.
			const [inserted] = (await db()("guilds")
				.insert({ id: this.guild, prefix: DEFAULT_PREFIX })
				.onConflict("id")
				.ignore()
				.returning("*")) as GuildColumns[];
			data = inserted ? storedShape(inserted) : await select();
			if (!data)
				throw new Error(
					`no db entry was found for guild id ${this.guild}`,
				);
		}
		return data;
	}
	/** One column, from the process cache when it keeps that column. */
	async load<Name extends GuildColumn>(
		name: Name,
	): Promise<GuildColumns[Name]> {
		const hit = cache.get(this.guild)?.[name];
		if (hit !== undefined) return hit;
		const data = await this.loadRow();
		if (shouldCache[name]) {
			// two concurrent reads both write the same value here
			this.cached[name] = data[name];
		}
		return data[name];
	}
	/** undefined stores NULL (the setting is unset). */
	async save<Name extends GuildColumn>(
		name: Name,
		value: GuildColumns[Name],
	): Promise<void> {
		await this.saveColumns({ [name]: value });
	}
	/** Several columns in one update; undefined stores NULL. */
	async saveColumns(
		values: Partial<Omit<GuildColumns, "id">>,
	): Promise<void> {
		const names = keysOf(values);
		const update = () =>
			db()("guilds")
				.where({ id: this.guild })
				.update(
					Object.fromEntries(
						names.map((n) => [n, values[n] ?? null]),
					),
				);
		if (!(await update())) {
			// no settings row yet: create it (loadRow inserts one), then update it
			await this.loadRow();
			await update();
		}
		for (const name of names) {
			if (shouldCache[name]) this.cached[name] = values[name] as never;
			// so a load on this instance after a save returns the new value
			if (this.data) this.data[name] = values[name] as never;
		}
	}
	/** null or undefined unsets it. */
	async saveJson(name: GuildColumn, value: unknown): Promise<void> {
		await this.save(
			name,
			value == null ? undefined : (JSON.stringify(value) as never),
		);
	}
	/**
	 * Change a JSON column: read, `change` and write in one transaction that holds the row
	 * (Postgres) or the database (SQLite), so changes made at the same time all land, unlike a
	 * read then `saveJson`. `read` makes the value from the stored one (SQLite's text,
	 * Postgres' parsed JSON, null if unset): its default, and anything older ones lack.
	 * `change` edits it in place and returns what the caller gets; it runs inside the
	 * transaction, so it can't be async. A change that leaves the value as it was writes
	 * nothing (a refused command stores nothing). Throws if the guild's row is gone (its data
	 * was deleted since it was loaded): nothing is written then.
	 */
	async updateJson<T, R>(
		name: GuildColumn,
		read: (stored: unknown) => T,
		change: (value: T) => NotPromise<R>,
	): Promise<R> {
		await this.loadRow(); // the row exists
		const written = await db().transaction(async (trx) => {
			const row = (await trx("guilds")
				.where({ id: this.guild })
				.forUpdate()
				.first()) as GuildColumns | undefined;
			if (!row)
				throw new Error(
					`guild ${this.guild}: no settings row (its data was deleted)`,
				);
			const value = read(storedShape(row)[name]);
			const before = JSON.stringify(value);
			const result = change(value);
			const text = JSON.stringify(value);
			if (text === before) return { result };
			await trx("guilds")
				.where({ id: this.guild })
				.update({ [name]: text });
			return { text, result };
		});
		if (written.text !== undefined) {
			if (shouldCache[name]) this.cached[name] = written.text as never;
			if (this.data) this.data[name] = written.text as never;
		}
		return written.result;
	}
}
