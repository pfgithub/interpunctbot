// The questions each member turned off with "Don't ask again" (plans/ux-style.md rule 10):
// one row per member, per server, per kind of ask, kept until the server's data is deleted.

/** @param {import("knex").Knex} knex */
exports.up = async (knex) => {
	await knex.schema.createTable("skipped_asks", (t) => {
		t.string("guild_id").notNullable();
		t.string("user_id").notNullable();
		t.string("ask", 40).notNullable();
		t.bigInteger("created_at").notNullable();
		t.primary(["guild_id", "user_id", "ask"]);
	});
};

/** @param {import("knex").Knex} knex */
exports.down = async (knex) => {
	await knex.schema.dropTable("skipped_asks");
};
