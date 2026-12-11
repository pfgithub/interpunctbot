// Durable timed events (autodeletes, reminders); how they're scheduled and run:
// src/fancy/lib/TimedEventsAt2.ts.
exports.up = (knex, Promise) => {
	return knex.schema.createTable("timed_events_at2", (t) => {
		t.increments("id").notNull().primary();
		t.bigInteger("for_guild").notNull();
		t.bigInteger("time").notNull();
		t.json("event").notNull();
		t.boolean("completed").notNull();
	});
};

exports.down = (knex, Promise) => {
	return knex.schema.dropTable("timed_events_at2");
};
