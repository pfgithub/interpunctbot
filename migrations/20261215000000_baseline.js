// The schema as the migrations from 2018 to 2026-12-14 left it, in one migration. A
// database that ran those has this recorded in their place before knex runs
// (src/db/migrations.ts), so it never runs there.

/** Game and panel ids start past the ids of the old `games` table, which buttons still hold. */
const FIRST_ELEMENT_ID = 2 ** 31;

exports.up = async (knex) => {
	await knex.schema.createTable("guilds", (t) => {
		t.string("id").notNull().primary();
		t.string("prefix").notNull();
		t.string("logging");
		t.json("custom_commands");
		t.string("speedrun");
		t.string("unknown_commands");
		t.string("command_errors");
		t.string("fun_enabled", 10);
		t.json("autodelete");
		t.integer("autodelete_limit");
		t.json("quickrank");
		t.json("events");
		t.json("autoban");
		t.json("managebotrole");
		t.json("channeloptions");
		t.json("ticket");
	});

	await knex.schema.createTable("panels", (t) => {
		t.string("owner_id", 60).notNull(); // a guild's or a user's id
		t.string("name", 60).notNull();
		t.primary(["owner_id", "name"]);
		t.string("created_by", 60).notNull();
		t.double("last_updated").notNull(); // ms since the epoch
		t.json("data").notNull();
	});

	await knex.schema.createTable("timed_events", (t) => {
		t.increments("id").notNull().primary();
		t.string("for_guild", 32).notNull();
		t.bigInteger("time").notNull();
		t.json("event").notNull();
		t.boolean("completed").notNull();
		t.bigInteger("created_time");
		t.bigInteger("started_at_time");
		t.bigInteger("completed_at_time");
		t.string("status", 10);
		t.integer("error_id");
		t.string("search", 100);
		t.index(["search"], "idx_search", "hash");
		t.index(["for_guild"], "idx_for_guild", "hash");
		t.index(["time"], "idx_time", "btree");
		t.index(["time", "completed"], "idx_time_and_completed", "btree");
	});
	await knex.raw(
		"CREATE INDEX idx_timed_events_pending ON timed_events (time) WHERE completed = false",
	);

	await knex.schema.createTable("error_reports", (t) => {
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

	await knex.schema.createTable("usage_daily", (t) => {
		t.string("day", 10).notNull(); // YYYY-MM-DD, UTC
		t.integer("shard").notNull();
		t.string("metric", 64).notNull();
		t.string("key", 200).notNull();
		t.integer("count").notNull();
		t.integer("guilds").notNull();
		t.primary(["day", "shard", "metric", "key"]);
	});

	await knex.schema.createTable("stats_daily", (t) => {
		t.string("day", 10).notNull(); // YYYY-MM-DD, UTC
		t.integer("shard").notNull();
		t.string("metric", 64).notNull();
		t.string("key", 100).notNull();
		t.bigInteger("value").notNull();
		t.primary(["day", "shard", "metric", "key"]);
	});

	await knex.schema.createTable("guild_deletions", (t) => {
		t.string("guild_id", 30).primary();
		t.bigInteger("delete_after").notNull();
	});

	await knex.schema.createTable("elements", (t) => {
		t.bigIncrements("id");
		t.string("kind", 20).notNull();
		t.integer("stage").notNull();
		t.text("state").notNull();
		t.bigInteger("last_used").notNull();
		t.index(["last_used"], "idx_elements_last_used");
	});
	if (knex.client.config.client === "pg")
		await knex.raw(
			`alter sequence elements_id_seq restart with ${FIRST_ELEMENT_ID}`,
		);
	else
		await knex("sqlite_sequence").insert({
			name: "elements",
			seq: FIRST_ELEMENT_ID - 1,
		});
};

exports.down = async () => {
	throw new Error("The baseline can't be undone: it is the whole schema.");
};
