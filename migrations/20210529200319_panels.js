exports.up = (knex, Promise) => {
	return knex.schema.createTable("panels", (t) => {
		t.string("owner_id", 60).notNull(); // guild or user id;
		t.string("name", 60).notNull(); // name of the panel
		t.primary(["owner_id", "name"]); // a panel is found by its owner and name
		t.string("created_by", 60).notNull(); // author id
		t.float("last_updated").notNull(); // when the panel was last updated, in ms since epoch.
		t.json("data").notNull(); // panel data
	});
};

exports.down = (knex, Promise) => {
	return knex.schema.dropTable("panels");
};
