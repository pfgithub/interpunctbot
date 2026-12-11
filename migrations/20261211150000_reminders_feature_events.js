// Reminders are a framework feature's timed event (src/bot/features/fun/remindme.ts), stored
// as { kind: "feature", event: "send_pm", guild, data: { user_id, message } }. This rewrites
// the rows stored before in the old shape { kind: "send_pm", user_id, message }, so no code
// has to read that shape any more. `guild` is for_guild as text: SQLite reads the bigint
// column back as a JS number, which can't hold a snowflake.
//
// Only rows whose event mentions send_pm are read (autodeletes are most of the table), a
// page at a time.

const PAGE = 500;

/** Calls `change` for each row that may be a reminder; a returned value replaces its event. */
async function rewrite(knex, change) {
	let after = 0;
	for (;;) {
		const rows = await knex("timed_events_at2")
			.select(
				"id",
				"event",
				knex.raw("cast(for_guild as varchar(20)) as guild"),
			)
			.where("id", ">", after)
			.whereRaw("cast(event as text) like ?", ['%"send_pm"%'])
			.orderBy("id")
			.limit(PAGE);
		if (rows.length === 0) return;
		for (const row of rows) {
			let event;
			try {
				event =
					typeof row.event === "string"
						? JSON.parse(row.event)
						: row.event;
			} catch {
				continue; // a corrupted row stays as it is (the scheduler reports it)
			}
			const next = event && change(event, String(row.guild));
			if (next)
				await knex("timed_events_at2")
					.where({ id: row.id })
					.update({ event: JSON.stringify(next) });
		}
		after = rows[rows.length - 1].id;
	}
}

exports.up = async (knex) => {
	await rewrite(knex, (event, guild) =>
		event.kind === "send_pm"
			? {
					kind: "feature",
					event: "send_pm",
					guild,
					data: { user_id: event.user_id, message: event.message },
				}
			: undefined,
	);
};

exports.down = async (knex) => {
	await rewrite(knex, (event) =>
		event.kind === "feature" && event.event === "send_pm"
			? {
					kind: "send_pm",
					user_id: event.data.user_id,
					message: event.data.message,
				}
			: undefined,
	);
};
