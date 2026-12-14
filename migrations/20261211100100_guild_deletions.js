// Servers the bot was removed from, whose data is deleted after a delay
// (src/db/guild-deletion.ts): `delete_after` is ms since the epoch. A row is removed when the
// data is deleted, or when the bot turns out to still be (or be again) in the server.
exports.up = async (knex) => {
	await knex.schema.createTable("guild_deletions", (t) => {
		t.string("guild_id", 30).primary();
		t.bigInteger("delete_after").notNull();
	});
};

exports.down = async (knex) => {
	await knex.schema.dropTable("guild_deletions");
};
