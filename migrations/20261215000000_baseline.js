// The schema as the migrations from 2018 to 2026-12-14 left it, in one migration. A
// database that ran those has this recorded in their place before knex runs
// (src/db/migrations.ts), so it never runs there.
//
// Self-contained on purpose: a migration has to run the same forever, so it declares its own
// helpers (isPostgres) instead of importing src/, which changes.

/** Game and panel ids start past the ids of the old `games` table, which buttons still hold. */
const FIRST_ELEMENT_ID = 2 ** 31;

/** @param {import("knex").Knex} knex */
function isPostgres(knex) {
	/** @type {import("knex").Knex.Client} */
	const client = knex.client;
	return client.config.client === "pg";
}

/** @param {import("knex").Knex} knex */
exports.up = async (knex) => {
	await knex.schema.createTable("guilds", (t) => {
		t.string("id").notNullable().primary();
		t.string("prefix").notNullable();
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
		t.string("owner_id", 60).notNullable(); // a guild's or a user's id
		t.string("name", 60).notNullable();
		t.primary(["owner_id", "name"]);
		t.string("created_by", 60).notNullable();
		t.double("last_updated").notNullable(); // ms since the epoch
		t.json("data").notNullable();
	});

	await knex.schema.createTable("timed_events", (t) => {
		t.increments("id").notNullable().primary();
		t.string("for_guild", 32).notNullable();
		t.bigInteger("time").notNullable();
		t.json("event").notNullable();
		t.boolean("completed").notNullable();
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
		t.increments("id").notNullable().primary();
		t.string("guild", 32).notNullable();
		t.string("fingerprint", 64).notNullable();
		t.string("source", 100).notNullable();
		t.string("message", 300).notNullable();
		t.text("stack").notNullable();
		t.text("context").notNullable();
		t.integer("count").notNullable();
		t.bigInteger("first_seen").notNullable();
		t.bigInteger("last_seen").notNullable();
		t.unique(["guild", "fingerprint"], {
			indexName: "error_reports_guild_fingerprint",
		});
		t.index(["last_seen"], "error_reports_last_seen");
	});

	await knex.schema.createTable("usage_daily", (t) => {
		t.string("day", 10).notNullable(); // YYYY-MM-DD, UTC
		t.integer("shard").notNullable();
		t.string("metric", 64).notNullable();
		t.string("key", 200).notNullable();
		t.integer("count").notNullable();
		t.integer("guilds").notNullable();
		t.primary(["day", "shard", "metric", "key"]);
	});

	await knex.schema.createTable("stats_daily", (t) => {
		t.string("day", 10).notNullable(); // YYYY-MM-DD, UTC
		t.integer("shard").notNullable();
		t.string("metric", 64).notNullable();
		t.string("key", 100).notNullable();
		t.bigInteger("value").notNullable();
		t.primary(["day", "shard", "metric", "key"]);
	});

	await knex.schema.createTable("guild_deletions", (t) => {
		t.string("guild_id", 30).primary();
		t.bigInteger("delete_after").notNullable();
	});

	await knex.schema.createTable("elements", (t) => {
		t.bigIncrements("id");
		t.string("kind", 20).notNullable();
		t.integer("stage").notNullable();
		t.text("state").notNullable();
		t.bigInteger("last_used").notNullable();
		t.index(["last_used"], "idx_elements_last_used");
	});
	if (isPostgres(knex))
		await knex.raw(
			`alter sequence elements_id_seq restart with ${String(FIRST_ELEMENT_ID)}`,
		);
	else
		await knex("sqlite_sequence").insert({
			name: "elements",
			seq: FIRST_ELEMENT_ID - 1,
		});
};

exports.down = () => {
	throw new Error("The baseline can't be undone: it is the whole schema.");
};
