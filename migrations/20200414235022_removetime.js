exports.up = (knex, Promise) => {
	return knex.schema.table("timed_events", (t) => {
		t.dropColumn("time");
	});
};

exports.down = (knex, Promise) => {
	return knex.schema.table("timed_events", (t) => {
		// the dropped values are gone
		throw new Error("Oops! you can't revert a dropped column... rip :(");
	});
};
