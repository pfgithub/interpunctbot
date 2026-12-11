// timed_events_at2.for_guild as text, like every other snowflake column read in JS: SQLite
// stored it as an integer and read it back as a JS number, which can't hold a snowflake
// (error reports got a rounded guild id). Existing values convert exactly on both
// databases; the index on it is kept.
exports.up = async (knex) => {
	await knex.schema.alterTable("timed_events_at2", (t) => {
		t.string("for_guild", 32).notNull().alter();
	});
};

exports.down = async (knex) => {
	await knex.schema.alterTable("timed_events_at2", (t) => {
		t.bigInteger("for_guild").notNull().alter();
	});
};
