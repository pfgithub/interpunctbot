// A guild's row in `guilds`: its settings, one column per setting, with a process-wide cache
// of the columns read most. Only the row: what a column holds, its default and its old
// shapes are the owning feature's (its storage.ts).

import type { Knex } from "knex";
import { db } from "./knex";
import { TABLES } from "./tables";
import { reportError } from "../observability/report-error";

/** The columns of `guilds` and how they're stored (JSON columns as text: `getJson`). */
export type GuildColumns = {
	id: string;
	prefix: string;
	logging?: string;
	custom_commands?: string;
	autoban?: string;
	unknown_commands?: string;
	command_errors?: string;
	speedrun_game?: string;
	speedrun_category?: string;
	/** SQLite returns 0 or 1 */
	fun_enabled?: boolean | number;
	autodelete?: string;
	autodelete_limit?: number;
	quickrank?: string;
	events?: string;
	manage_bot_role?: string;
	channel_options?: string;
	ticket?: string;
};
export type GuildColumn = Exclude<keyof GuildColumns, "id">;
type Cached = { [key in keyof GuildColumns]?: GuildColumns[key] };

const cache: Map<string, Cached> = new Map();
/** guild id → its row being loaded (getOrLoadData) */
const loading = new Map<string, Promise<GuildColumns>>();
/**
 * guild id → how often its cache was dropped. An instance made before a drop may hold the
 * old row, so it doesn't write the cache any more (see `cached`).
 */
const generations = new Map<string, number>();
function dropCache(guildId: string): void {
	cache.delete(guildId);
	loading.delete(guildId);
	generations.set(guildId, (generations.get(guildId) ?? 0) + 1);
}

/** Columns kept in the process-wide cache once read; the others come from the row each instance loads. */
const shouldCache: { [column in GuildColumn]?: true } = {
	prefix: true,
	logging: true,
	autodelete: true,
	quickrank: true,
	manage_bot_role: true,
	channel_options: true,
	ticket: true,
	// the welcome and goodbye messages, read on every member join and leave
	events: true,
};

export function tryParse<T>(json: string | undefined, defaultValue: T): T {
	if (!json) {
		return defaultValue;
	}
	// knex's SQLite driver returns json columns as strings, its Postgres driver already decoded
	if (typeof json !== "string") return json;
	try {
		return JSON.parse(json) as T;
	} catch {
		// not the value, nor the parser's message (which quotes it): it's server configuration
		reportError(
			"0",
			"tryParse",
			new Error(`Malformed JSON (${json.length} chars)`),
		);
		return defaultValue;
	}
}

/** R, unless it's a promise (then never: the callback must not be async). */
export type NotPromise<R> = R extends PromiseLike<unknown> ? never : R;

/**
 * One guild's row in `guilds`, with a process-wide cache of the `shouldCache` columns. An
 * instance lives for one handler; it loads the row once.
 *
 * A handler still running when the guild's data is deleted (at least 10 minutes after the
 * bot was removed, src/db/guild-deletion.ts) can write into a row that is gone. On an instance
 * that hadn't loaded the row, `set` and `updateJson` create it again with that one column
 * (until the next removal deletes it). On one that had, `set` changes nothing, and
 * `updateJson` throws: its caller's error report is an `error_reports` row (ids only, purged
 * after 30 days).
 */
export default class GuildRow {
	readonly guild: string;
	private data?: GuildColumns;
	/** the guild's cache generation when this instance was made */
	private readonly generation: number;
	/**
	 * Drop what this process cached for a guild. Called when the bot leaves or joins it: its
	 * data may be deleted meanwhile by another process (the pending-deletion sweep runs in
	 * process 0), and a re-invited guild must be read from the database again. Instances made
	 * before this don't write the cache any more.
	 */
	static forget(guildId: string): void {
		dropCache(guildId);
	}
	/**
	 * The guild's entry in the process cache, made again if it was forgotten meanwhile; for an
	 * instance made before the guild was forgotten, a scratch object that isn't the cache.
	 */
	private get cached(): Cached {
		if ((generations.get(this.guild) ?? 0) !== this.generation) return {};
		let entry = cache.get(this.guild);
		if (!entry) cache.set(this.guild, (entry = {}));
		return entry;
	}
	constructor(guildId: string) {
		this.guild = guildId;
		this.generation = generations.get(guildId) ?? 0;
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
			for (const { name, serverColumn } of TABLES)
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
	async getOrLoadData(): Promise<GuildColumns> {
		if (this.data) {
			return this.data;
		}
		// Several handlers of one message (the command path and the raw-event autodelete
		// rules) load the same guild's row: share one load while it's in flight.
		let pending = loading.get(this.guild);
		if (!pending) {
			const load: Promise<GuildColumns> = this.loadData().finally(() => {
				if (loading.get(this.guild) === load)
					loading.delete(this.guild);
			});
			loading.set(this.guild, (pending = load));
		}
		this.data = await pending;
		return this.data;
	}
	private async loadData(): Promise<GuildColumns> {
		const select = async () =>
			(await db()("guilds").where({ id: this.guild }))[0] as
				GuildColumns | undefined;
		let data = await select();
		if (!data) {
			// Several handlers can load a new guild at once (on Postgres they raced and one
			// failed with a duplicate key). The insert is idempotent; then read the row back,
			// whoever created it.
			const [inserted] = (await db()("guilds")
				.insert({ id: this.guild, prefix: "ip!" })
				.onConflict("id")
				.ignore()
				.returning("*")) as GuildColumns[];
			data = inserted ?? (await select());
			if (!data)
				throw new Error(
					`no db entry was found for guild id ${this.guild}`,
				);
		}
		return data;
	}
	async get<Name extends GuildColumn>(
		name: Name,
	): Promise<GuildColumns[Name]> {
		const hit = cache.get(this.guild)?.[name];
		if (hit !== undefined) return hit;
		const data = await this.getOrLoadData();
		if (shouldCache[name]) {
			// two concurrent reads both write the same value here
			this.cached[name] = data[name];
		}
		return data[name];
	}
	/** undefined stores NULL (the setting is unset). */
	async set<Name extends GuildColumn>(
		name: Name,
		value: GuildColumns[Name],
	): Promise<void> {
		await this.setColumns({ [name]: value });
	}
	/** Several columns in one update; undefined stores NULL. */
	async setColumns(values: Partial<Omit<GuildColumns, "id">>): Promise<void> {
		const names = Object.keys(values) as GuildColumn[];
		const update = () =>
			db()("guilds")
				.where({ id: this.guild })
				.update(
					Object.fromEntries(
						names.map((n) => [n, values[n] ?? null]),
					),
				);
		if (!(await update())) {
			// no settings row yet: create it (getOrLoadData inserts one), then update it
			await this.getOrLoadData();
			await update();
		}
		for (const name of names) {
			if (shouldCache[name]) this.cached[name] = values[name] as never;
			// so a get on this instance after a set returns the new value
			if (this.data) this.data[name] = values[name] as never;
		}
	}
	/** A JSON column's value, or `defaultValue` if it is unset (or unreadable). */
	async getJson<T>(name: GuildColumn, defaultValue: T): Promise<T> {
		return tryParse(
			(await this.get(name)) as string | undefined,
			defaultValue,
		);
	}
	/** null or undefined unsets it. */
	async setJson(name: GuildColumn, value: unknown): Promise<void> {
		await this.set(
			name,
			value == null ? undefined : (JSON.stringify(value) as never),
		);
	}
	/**
	 * Change a JSON column: read, `change` and write in one transaction that holds the row
	 * (Postgres) or the database (SQLite), so changes made at the same time all land, unlike a
	 * `getJson` then `setJson`. `read` makes the value from the stored one (undefined if unset):
	 * its default, and anything older ones lack. `change` edits it in place and returns what
	 * the caller gets; it runs inside the transaction, so it can't be async. A change that
	 * leaves the value as it was writes nothing (a refused command stores nothing). Throws if
	 * the guild's row is gone (its data was deleted since it was loaded): nothing is written
	 * then.
	 */
	async updateJson<T, R>(
		name: GuildColumn,
		read: (stored: string | undefined) => T,
		change: (value: T) => NotPromise<R>,
	): Promise<R> {
		await this.getOrLoadData(); // the row exists
		const written = await db().transaction(async (trx) => {
			const row = (await trx("guilds")
				.where({ id: this.guild })
				.forUpdate()
				.first()) as GuildColumns | undefined;
			if (!row)
				throw new Error(
					`guild ${this.guild}: no settings row (its data was deleted)`,
				);
			const value = read(row[name] as string | undefined);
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
