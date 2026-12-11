// Pending-event lookups (updateNextEvent: completed = false ORDER BY time) only need the
// few uncompleted rows; a partial index keeps that fast however many completed rows
// there are. Postgres (9.5+ for IF NOT EXISTS) and SQLite both support partial indexes.
// IF NOT EXISTS so a database where the same index was created by hand migrates cleanly.
exports.up = async (knex) => {
	await knex.raw(
		"CREATE INDEX IF NOT EXISTS idx_timed_events_at2_pending ON timed_events_at2 (time) WHERE completed = false",
	);
};

exports.down = async (knex) => {
	await knex.raw("DROP INDEX IF EXISTS idx_timed_events_at2_pending");
};
