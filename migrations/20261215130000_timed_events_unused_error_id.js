// timed_events.error_id: nothing ever set it (every row has NULL); a failed event's report is
// found by its kind and time in error_reports. down adds it back, empty.

/** @param {import("knex").Knex} knex */
exports.up = async (knex) => {
	// not knex's dropColumn: on SQLite it rebuilds the table, and the partial index on
	// pending events comes back without its WHERE
	await knex.raw("ALTER TABLE timed_events DROP COLUMN error_id");
};

/** @param {import("knex").Knex} knex */
exports.down = async (knex) => {
	await knex.schema.alterTable("timed_events", (t) => {
		t.integer("error_id");
	});
};
