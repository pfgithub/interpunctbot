// One cleanup of the guild settings and the old tables, so the schema changes once
// (plans/unclean.md, data layer):
//
// - Old settings formats become today's, so the code reads only today's:
//     `welcome` / `goodbye` (text with %s for the name and @s for the mention) become the
//       `events` messages they were shown as, in the system messages channel;
//     `quotes` becomes the custom command list `quote` (unless one exists), and bare
//       pastebin ids in `searchablePastebins` become list entries;
//     `nameScreening` becomes the autoban words where `nameScreening2` has none.
// - Columns and tables nothing reads any more are dropped.
// - Who sees command errors and unknown-command answers is stored as always, admins or never
//   (it was "true"/"false"/"noone" for one and "true"/"admins"/"false" for the other, with
//   "false" meaning different things).
// - Renamed: `searchablePastebins` → `custom_commands`, `nameScreening2` → `autoban`,
//   `failedPrecheckMessages` → `command_errors`, `unknownCommandMessages` →
//   `unknown_commands`, `funEnabled` → `fun_enabled`, and the table `timed_events_at2` →
//   `timed_events` (the old `timed_events` is one of the dropped).
//
// down: the names and the columns come back, and the tables come back empty. The converted
// settings stay converted (the code before this reads them the same way); what the dropped
// tables and columns held is gone.

const DEAD_COLUMNS = {
	quotes: (t) => t.string("quotes"),
	disabled_commands: (t) => t.json("disabled_commands"),
	bot_updates: (t) => t.string("bot_updates"),
	rankmojis: (t) => t.json("rankmojis"),
	rankmojiChannel: (t) => t.string("rankmojiChannel"),
	nameScreening: (t) => t.json("nameScreening"),
	permreplacements: (t) => t.json("permreplacements"),
	welcome: (t) => t.string("welcome", 1024),
	goodbye: (t) => t.string("goodbye", 1024),
	rankingchannels: (t) => t.json("rankingchannels"),
	channel_spacing: (t) => t.string("channel_spacing"),
	speedrunv2: (t) => t.json("speedrunv2"),
	limits: (t) => t.json("limits"),
	pmonfailure: (t) => t.string("pmonfailure"),
	quickrank_limit: (t) => t.integer("quickrank_limit"),
};

const DEAD_TABLES = {
	timed_events: (t) => {
		t.increments("id");
		t.json("event").notNullable();
		t.boolean("completed").notNullable();
		t.bigInteger("time_64b");
	},
	messages_per: (t) => {
		t.string("id").primary();
		t.json("data").notNullable();
	},
	errors: (t) => {
		t.increments("id");
		t.bigInteger("guild").notNullable();
		t.bigInteger("time").notNullable();
		t.string("source", 100).notNullable();
		t.json("content").notNullable();
	},
	channels: (t) => {
		t.string("id").primary();
		t.string("guildID").notNullable();
		t.string("pinnedMessageID").notNullable();
	},
	channeloptions: (t) => {
		t.string("id").primary();
		t.string("guildID").notNullable();
		t.json("options");
	},
	games: (t) => {
		t.increments("id");
		t.json("data").notNullable();
		t.bigInteger("last_used").notNullable().defaultTo(0);
		t.index(["last_used"], "idx_games_last_used");
	},
};

const RENAMED_COLUMNS = [
	["searchablePastebins", "custom_commands"],
	["nameScreening2", "autoban"],
	["failedPrecheckMessages", "command_errors"],
	["unknownCommandMessages", "unknown_commands"],
	["funEnabled", "fun_enabled"],
];

/** Each audience setting's old stored values, as always, admins or never. */
const AUDIENCES = {
	failedPrecheckMessages: { true: "always", false: "admins", noone: "never" },
	unknownCommandMessages: {
		true: "always",
		admins: "admins",
		false: "never",
	},
};

/**
 * Each audience column's old values as always, admins or never; `back`: the other way. No
 * value written is one read later in the same pass, so the order doesn't matter.
 */
async function rewriteAudiences(knex, back) {
	for (const [column, values] of Object.entries(AUDIENCES))
		for (const [from, to] of Object.entries(back ? invert(values) : values))
			if (from !== to)
				await knex("guilds")
					.where(column, from)
					.update({ [column]: to });
}
const invert = (o) =>
	Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));

/** A json column's value: SQLite returns the text, Postgres the parsed value; undefined if unreadable. */
function json(value) {
	if (value == null || value === "") return undefined;
	if (typeof value !== "string") return value;
	try {
		return JSON.parse(value);
	} catch {
		return undefined;
	}
}

/** An old welcome or goodbye text as the message it was shown as. */
const oldMessage = (text) => ({
	action: "message",
	message: text.split("%s").join("{Name}").split("@s").join("{Mention}"),
	channel: "{SystemMessagesChannel}",
});

/** The row's changed settings, or undefined if nothing changes. */
function converted(row) {
	const change = {};

	const welcome = row.welcome || undefined;
	const goodbye = row.goodbye || undefined;
	if (welcome || goodbye) {
		const events = json(row.events) ?? {};
		if (typeof events === "object" && !Array.isArray(events)) {
			let changed = false;
			if (!events.userJoin && welcome) {
				events.userJoin = oldMessage(welcome);
				changed = true;
			}
			if (!events.userLeave && goodbye) {
				events.userLeave = oldMessage(goodbye);
				changed = true;
			}
			if (changed) change.events = JSON.stringify(events);
		}
	}

	const lists = json(row.searchablePastebins);
	const quotes = row.quotes || undefined;
	if (lists !== undefined || quotes) {
		const commands =
			lists && typeof lists === "object" && !Array.isArray(lists)
				? lists
				: {};
		let changed = false;
		for (const [name, value] of Object.entries(commands))
			if (typeof value === "string") {
				commands[name] = { type: "list", pastebin: value };
				changed = true;
			}
		if (quotes && !Object.hasOwn(commands, "quote")) {
			commands.quote = { type: "list", pastebin: quotes };
			changed = true;
		}
		if (changed) change.searchablePastebins = JSON.stringify(commands);
	}

	if (row.nameScreening2 == null) {
		const words = json(row.nameScreening);
		if (Array.isArray(words)) change.nameScreening2 = JSON.stringify(words);
	}

	return Object.keys(change).length ? change : undefined;
}

exports.up = async (knex) => {
	// the old formats, a batch of rows at a time
	let after = "";
	for (;;) {
		const rows = await knex("guilds")
			.where("id", ">", after)
			.andWhere((q) =>
				q
					.whereNotNull("welcome")
					.orWhereNotNull("goodbye")
					.orWhereNotNull("quotes")
					.orWhereNotNull("searchablePastebins")
					.orWhereNotNull("nameScreening"),
			)
			.orderBy("id")
			.limit(500)
			.select(
				"id",
				"welcome",
				"goodbye",
				"events",
				"quotes",
				"searchablePastebins",
				"nameScreening",
				"nameScreening2",
			);
		if (!rows.length) break;
		for (const row of rows) {
			const change = converted(row);
			if (change)
				await knex("guilds").where({ id: row.id }).update(change);
		}
		after = rows[rows.length - 1].id;
	}

	await rewriteAudiences(knex, false);

	for (const column of Object.keys(DEAD_COLUMNS))
		await knex.raw("ALTER TABLE ?? DROP COLUMN ??", ["guilds", column]);
	for (const [from, to] of RENAMED_COLUMNS)
		await knex.raw("ALTER TABLE ?? RENAME COLUMN ?? TO ??", [
			"guilds",
			from,
			to,
		]);

	for (const table of Object.keys(DEAD_TABLES))
		await knex.schema.dropTableIfExists(table);

	await knex.schema.renameTable("timed_events_at2", "timed_events");
	await knex.raw("DROP INDEX IF EXISTS idx_timed_events_at2_pending");
	await knex.raw(
		"CREATE INDEX IF NOT EXISTS idx_timed_events_pending ON timed_events (time) WHERE completed = false",
	);
};

exports.down = async (knex) => {
	await knex.raw("DROP INDEX IF EXISTS idx_timed_events_pending");
	await knex.schema.renameTable("timed_events", "timed_events_at2");
	await knex.raw(
		"CREATE INDEX IF NOT EXISTS idx_timed_events_at2_pending ON timed_events_at2 (time) WHERE completed = false",
	);

	for (const [table, columns] of Object.entries(DEAD_TABLES))
		await knex.schema.createTable(table, columns);

	for (const [from, to] of RENAMED_COLUMNS)
		await knex.raw("ALTER TABLE ?? RENAME COLUMN ?? TO ??", [
			"guilds",
			to,
			from,
		]);
	await rewriteAudiences(knex, true);
	await knex.schema.alterTable("guilds", (t) => {
		for (const add of Object.values(DEAD_COLUMNS)) add(t);
	});
};
