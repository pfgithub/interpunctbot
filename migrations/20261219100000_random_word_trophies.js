// Random word's trophies: one row per member (and one for the bot itself) per server, kept
// until the server's data is deleted.

/** @param {import("knex").Knex} knex */
exports.up = async (knex) => {
	await knex.schema.createTable("random_word_trophies", (t) => {
		t.string("guild_id").notNullable();
		t.string("user_id").notNullable();
		t.integer("trophies").notNullable();
		t.primary(["guild_id", "user_id"]);
	});
};

/** @param {import("knex").Knex} knex */
exports.down = async (knex) => {
	await knex.schema.dropTable("random_word_trophies");
};
