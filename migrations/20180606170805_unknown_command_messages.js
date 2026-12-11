exports.up = (knex, Promise) => {
	return knex.schema.table("guilds", (t) => {
		t.string("unknownCommandMessages", 255); // "true" | "admins" | "false" (Database.getUnknownCommandMessages)
	});
};

exports.down = (knex, Promise) => {
	return knex.schema.table("guilds", (t) => {
		t.dropColumn("unknownCommandMessages");
	});
};
