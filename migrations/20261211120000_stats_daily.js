// Daily snapshots of numbers that only exist as a current state (src/observability/db-stats.ts): guild count
// per bot process, guilds that configured each feature, table row counts, error
// fingerprints. Prometheus keeps them for the charts; this table keeps them in the
// database (and so in the nightly backup) for as long as the bot runs.
//
// One row per (UTC day, process, metric, key), overwritten during the day, so the last
// write of a day is that day's value. `shard` is the bot process index (as in
// usage_daily): each process writes its own guild count, process 0 the database-wide
// numbers. Keys are code-defined names (feature names, table names, rule types), never
// ids or content.

exports.up = async (knex) => {
	await knex.schema.createTable("stats_daily", (t) => {
		t.string("day", 10).notNull(); // YYYY-MM-DD, UTC
		t.integer("shard").notNull();
		t.string("metric", 64).notNull();
		t.string("key", 100).notNull();
		t.bigInteger("value").notNull();
		t.primary(["day", "shard", "metric", "key"]);
	});
};

exports.down = async (knex) => {
	await knex.schema.dropTable("stats_daily");
};
