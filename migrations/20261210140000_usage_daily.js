// Feature-usage counters (plans/modernization.md, Phase 4 "Feature-usage data for
// product decisions"; written by src/usage.ts, queries in plans/usage-queries.md).
//
// One row per (UTC day, shard, metric, key). Counts only: never message content,
// user ids, guild ids or custom command names. `guilds` is the number of distinct
// guilds this shard saw for that key on that day (the guild ids themselves are only
// held in memory). Each shard owns its rows, so it can keep `guilds` exact for its
// own guilds; totals sum over shards (a guild lives on exactly one shard).

exports.up = async (knex) => {
	await knex.schema.createTable("usage_daily", (t) => {
		t.string("day", 10).notNull(); // YYYY-MM-DD, UTC
		t.integer("shard").notNull();
		t.string("metric", 64).notNull();
		t.string("key", 200).notNull();
		t.integer("count").notNull();
		t.integer("guilds").notNull();
		t.primary(["day", "shard", "metric", "key"]);
	});
};

exports.down = async (knex) => {
	await knex.schema.dropTable("usage_daily");
};
