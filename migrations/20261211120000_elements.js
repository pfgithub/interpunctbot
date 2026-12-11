// Persistent components of the command framework (src/bot/framework/elements.ts): one row
// per interactive message, its state as JSON, and `stage`, which goes up on every update
// so a click on an older render is refused. `last_used` (ms since the epoch) is bumped on
// every click; src/retention.ts deletes rows unused for 90 days.
//
// Button games still live in `games` until each one is ported. A ported game copies its
// `games` row here under the same id the first time an old `GAME|<id>|…` button is
// clicked, so ids here start above anything `games` (an int4 serial) can hold.
const FIRST_ID = 2 ** 31;

exports.up = async (knex) => {
	await knex.schema.createTable("elements", (t) => {
		t.bigIncrements("id");
		t.string("kind", 20).notNull();
		t.integer("stage").notNull();
		// JSON as text: the same on SQLite and Postgres
		t.text("state").notNull();
		t.bigInteger("last_used").notNull();
		t.index(["last_used"], "idx_elements_last_used");
	});
	if (knex.client.config.client === "pg") {
		await knex.raw(
			`alter sequence elements_id_seq restart with ${FIRST_ID}`,
		);
	} else {
		await knex("sqlite_sequence").insert({
			name: "elements",
			seq: FIRST_ID - 1,
		});
	}
};

exports.down = async (knex) => {
	await knex.schema.dropTable("elements");
};
