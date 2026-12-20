// The button games move to the command framework's persistent elements
// (src/bot/framework/elements.ts): every `games` row is copied into `elements` under the
// same id, with its kind and stage lifted out of the JSON, so buttons already posted
// (`GAME|<id>|<kind>|<stage>|<name>`) find their game there. `elements` ids start at 2^31,
// above anything `games` (an int4 serial) holds, so the copied ids never meet the
// sequence (and on Postgres, explicit ids don't advance it). Nothing writes `games` after
// this; its rows age out (src/jobs/retention.ts), and the table can be dropped later.
//
// A row whose JSON has no kind or stage could never be played (every click answered "This
// game no longer exists." or failed), so it isn't copied.

const BATCH = 500;

exports.up = async (knex) => {
	let after = 0;
	for (;;) {
		const rows = await knex("games")
			.where("id", ">", after)
			.orderBy("id")
			.limit(BATCH)
			.select("id", "data", "last_used");
		if (rows.length === 0) return;
		const copies = [];
		for (const row of rows) {
			let data;
			try {
				data =
					typeof row.data === "string"
						? JSON.parse(row.data)
						: row.data;
			} catch {
				continue;
			}
			if (
				!data ||
				typeof data.kind !== "string" ||
				data.kind.length > 20 ||
				!Number.isSafeInteger(data.stage)
			)
				continue;
			copies.push({
				id: row.id,
				kind: data.kind,
				stage: data.stage,
				state: JSON.stringify(data.state ?? null),
				last_used: row.last_used,
			});
		}
		if (copies.length) await knex("elements").insert(copies);
		after = rows[rows.length - 1].id;
	}
};

exports.down = async (knex) => {
	await knex("elements")
		.where("id", "<", 2 ** 31)
		.del();
};
