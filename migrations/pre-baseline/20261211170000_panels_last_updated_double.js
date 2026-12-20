// panels.last_updated as a double on Postgres: `float` made it a 4-byte real there, which
// rounds a millisecond timestamp to about two minutes, so the panel editor's overwrite
// question said "-80000 ms ago" and "This was edited" about the member's own save.
// SQLite's REAL is already a double. Existing (rounded) values are kept.
exports.up = async (knex) => {
	if (knex.client.config.client !== "pg") return;
	await knex.raw(
		"alter table panels alter column last_updated type double precision",
	);
};

exports.down = async (knex) => {
	if (knex.client.config.client !== "pg") return;
	await knex.raw("alter table panels alter column last_updated type real");
};
