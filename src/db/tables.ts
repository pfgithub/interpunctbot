// Every table the migrations make, its columns, and where it keeps a server's id: the code's
// one description of the schema. Deleting a server's data clears the server's rows
// (guild-deletion.ts deleteGuildData), the startup check for servers the bot left reads their ids
// (guild-deletion.ts), db-stats exports the tables' sizes, and GuildRow's column types come
// from `guilds`. tests/unit/db/schema.test.ts checks the migrated database against it.

import { keysOf } from "../lib/safekeys";

/** A column's kind; `?` if it may be null. */
type Kind =
	"string" | "text" | "json" | "integer" | "bigint" | "boolean" | "float";
type ColumnSpec = Kind | `${Kind}?`;

export type Table = {
	columns: Record<string, ColumnSpec>;
	/** The column with a server's id; its rows are deleted with the server's data. */
	serverColumn?: string;
	/**
	 * Its server ids are checked at startup for servers the bot left while it wasn't
	 * connected. Only the settings row: a server with data has one.
	 */
	reconcile?: true;
};

export const TABLES = {
	/** a server's settings, one column per setting (JSON ones: db/stored-json.ts) */
	guilds: {
		serverColumn: "id",
		reconcile: true,
		columns: {
			id: "string",
			prefix: "string",
			logging: "string?",
			custom_commands: "json?",
			speedrun_game: "string?",
			speedrun_category: "string?",
			unknown_commands: "string?",
			command_errors: "string?",
			fun_enabled: "boolean?",
			autodelete: "json?",
			autodelete_limit: "integer?",
			quickrank: "json?",
			member_messages: "json?",
			autoban: "json?",
			manage_bot_role: "string?",
			pinbottom: "json?",
			ticket: "json?",
		},
	},
	/** saved panels: a server's, or a user's own (owner_id a user id), which stay */
	panels: {
		serverColumn: "owner_id",
		columns: {
			owner_id: "string",
			name: "string",
			created_by: "string",
			last_updated: "float",
			data: "json",
		},
	},
	timed_events: {
		serverColumn: "guild_id",
		columns: {
			id: "integer",
			guild_id: "string",
			due_at: "bigint",
			event: "json",
			completed: "boolean",
			created_at: "bigint?",
			started_at: "bigint?",
			completed_at: "bigint?",
			status: "string?",
			key: "string?",
		},
	},
	error_reports: {
		serverColumn: "guild_id",
		columns: {
			id: "integer",
			guild_id: "string",
			fingerprint: "string",
			source: "string",
			message: "string",
			stack: "text",
			context: "text",
			count: "integer",
			first_seen: "bigint",
			last_seen: "bigint",
		},
	},
	/** game boards and other buttons: not a server's, purged when unused (jobs/retention.ts) */
	elements: {
		columns: {
			id: "bigint",
			kind: "string",
			stage: "integer",
			state: "text",
			last_used: "bigint",
		},
	},
	/** counts per day and bot process, not per server */
	usage_daily: {
		columns: {
			day: "string",
			process: "integer",
			metric: "string",
			key: "string",
			count: "integer",
			guilds: "integer",
		},
	},
	stats_daily: {
		columns: {
			day: "string",
			process: "integer",
			metric: "string",
			key: "string",
			value: "bigint",
		},
	},
	/**
	 * the questions a member turned off with "Don't ask again" (src/bot/framework/skipped-asks.ts); not
	 * reconciled: saving one makes sure the server has a settings row, which is
	 */
	skipped_asks: {
		serverColumn: "guild_id",
		columns: {
			guild_id: "string",
			user_id: "string",
			ask: "string",
			created_at: "bigint",
		},
	},
	/**
	 * random word's trophies per member and server, the bot's own under its id
	 * (src/bot/features/games/random-word/trophies.ts); not reconciled, as skipped_asks
	 */
	random_word_trophies: {
		serverColumn: "guild_id",
		columns: {
			guild_id: "string",
			user_id: "string",
			trophies: "integer",
		},
	},
	/** the deletions themselves (guild-deletion.ts) */
	guild_deletions: {
		columns: { guild_id: "string", delete_after: "bigint" },
	},
} as const satisfies Record<string, Table>;

export type TableName = keyof typeof TABLES;

/** Each table, with its name. */
export const tableList = (): (Table & { name: TableName })[] =>
	keysOf(TABLES).map((name) => ({
		name,
		...TABLES[name],
	}));

/** The TypeScript type of a column's value as the database drivers return it. */
type ValueOf<K extends Kind> = K extends "integer" | "float"
	? number
	: K extends "bigint"
		? number | string
		: // SQLite returns 0 or 1
			K extends "boolean"
			? boolean | number
			: // json: SQLite returns the text, Postgres the parsed value (db/stored-json.ts reads it)
				K extends "json"
				? unknown
				: string;
type Row<C extends Record<string, ColumnSpec>> = {
	-readonly [
		N in keyof C as C[N] extends `${string}?` ? never : N
	]: C[N] extends Kind ? ValueOf<C[N]> : never;
} & {
	-readonly [
		N in keyof C as C[N] extends `${string}?` ? N : never
	]?: C[N] extends `${infer K extends Kind}?` ? ValueOf<K> | null : never;
};
/** A table's row, from its columns. */
export type RowOf<T extends TableName> = Row<(typeof TABLES)[T]["columns"]>;
