// Game boards (button games) were kept forever. `last_used` (ms since the epoch) is set on
// create and on every interaction with the game; a daily purge (src/jobs/retention.ts) deletes
// games untouched for 90 days. Existing rows start the clock now.
exports.up = async (knex) => {
	await knex.schema.alterTable("games", (t) => {
		t.bigInteger("last_used").notNull().defaultTo(0);
	});
	await knex("games").update({ last_used: Date.now() });
	await knex.schema.alterTable("games", (t) => {
		t.index(["last_used"], "idx_games_last_used");
	});
};

exports.down = async (knex) => {
	await knex.schema.alterTable("games", (t) => {
		t.dropIndex(["last_used"], "idx_games_last_used");
		t.dropColumn("last_used");
	});
};
