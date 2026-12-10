// Deduplicated error reports, replacing the append-only `errors` table.
//
// One row per (guild, fingerprint), where the fingerprint is a hash of the
// source, the error message and the top stack frame. Repeats bump `count` and
// `last_seen`. Rows not seen for ~30 days are purged by the bot
// (src/fancy/lib/report_error.ts). `context` only ever holds ids/route
// information, never message content or config values.
//
// The old `errors` table is left in place: it can be very large, and it is
// emptied/dropped as an ops step (plans/modernization.md, Phase 2b.4), not in a
// migration.

exports.up = async knex => {
	await knex.schema.createTable("error_reports", t => {
		t.increments("id").notNull().primary();
		t.string("guild", 32).notNull();
		t.string("fingerprint", 64).notNull();
		t.string("source", 100).notNull();
		t.string("message", 300).notNull();
		t.text("stack").notNull();
		t.text("context").notNull();
		t.integer("count").notNull();
		t.bigInteger("first_seen").notNull();
		t.bigInteger("last_seen").notNull();
		t.unique(["guild", "fingerprint"], "error_reports_guild_fingerprint");
		t.index(["last_seen"], "error_reports_last_seen");
	});
};

exports.down = async knex => {
	await knex.schema.dropTable("error_reports");
};
