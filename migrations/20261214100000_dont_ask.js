// "Don't ask me again" (plans/ux-style.md D6): a member's choice to skip one question on one
// server, like the question before closing a ticket, until `until` (ms). A row past its time
// means nothing and is deleted when the member's choices are next read; /preferences lists
// and changes them. The server's data deletion clears its rows.

exports.up = async (knex) => {
	await knex.schema.createTable("dont_ask", (t) => {
		t.string("guild_id", 20).notNull();
		t.string("user_id", 20).notNull();
		t.string("question", 40).notNull();
		t.bigInteger("until").notNull();
		t.primary(["guild_id", "user_id", "question"]);
	});
};

exports.down = async (knex) => {
	await knex.schema.dropTable("dont_ask");
};
