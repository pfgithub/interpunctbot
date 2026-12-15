// Every table (migrations/), and where each keeps a server's id: what deleting a server's
// data clears (GuildRow.deleteAllData), where a server the bot left is found
// (guild-deletion.ts reconcileGuildDeletions) and whose sizes are exported (db-stats.ts).

export type Table = {
	name: string;
	/** The column with a server's id; its rows are deleted with the server's data. */
	serverColumn?: string;
	/**
	 * Its server ids are checked at startup for servers the bot left while it wasn't
	 * connected. Only the settings row: a server with data has one.
	 */
	reconcile?: true;
};

export const TABLES: readonly Table[] = [
	{ name: "guilds", serverColumn: "id", reconcile: true },
	// server panels; a user's own panels (owner_id a user id) stay
	{ name: "panels", serverColumn: "owner_id" },
	{ name: "timed_events", serverColumn: "guild_id" },
	{ name: "error_reports", serverColumn: "guild_id" },
	// game boards and other buttons: not a server's, purged when unused (jobs/retention.ts)
	{ name: "elements" },
	// counts per day, not per server
	{ name: "usage_daily" },
	{ name: "stats_daily" },
	// the deletions themselves (guild-deletion.ts)
	{ name: "guild_deletions" },
];
