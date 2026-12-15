// Settings stored as what they are, and column names in one style (snake_case, `guild_id`
// for a guild's id, `…_at` for a time):
//
// guilds
// - `fun_enabled` "true"/"false" → a boolean (unset is on, as before; anything else, too).
// - `speedrun` "gameID, categoryID" → `speedrun_game` and `speedrun_category` (a value
//   without both is unset, as the code read it).
// - `managebotrole` {"role": id} → `manage_bot_role`, the role id (an empty one is unset).
// - `channeloptions` → `pinbottom`: it holds only the messages kept at the bottom of channels,
//   per channel, whose keys become `message`, `mentions`, `design` and `lastCopy` (from
//   `pinBottom`, `pinBottomMentions`, `pinBottomDesign` and the misspelt `lastestPinBottom`).
// - `events` → `member_messages`, its `userJoin` and `userLeave` → `welcome` and `goodbye`.
// - `ticket`: its settings, which were all in `main`, are the value itself, with readable
//   keys (TICKET_KEYS): `joinmsg` → `welcome`, `deletetime` → `deleteAfter`,
//   `enable_assignment` → `claiming`, `messages` → `texts` (its `doublejoin` and `selfassign`
//   → `alreadyOpen` and `claimed`) and the rest; the logs channel `logs: {pretty}` →
//   `logsChannel` (its `uploads_2`, which nothing reads, is dropped). The ticket panels'
//   stored states (elements of kind TICKETS) are the same settings and change with them.
// - `quickrank`: `nameAlias` → `byName`, `timeAlias` → `byTime` (each time's `ltgt` "<" or
//   ">" → `when` "under" or "over"), `emojiAlias` → `byEmoji` (each the role id, not
//   `{role}`), `providesAlias` → `alsoGives` (each a list of role ids, not of `{role}`).
// timed_events
// - `time` → `due_at`, `for_guild` → `guild_id`, `created_time` → `created_at`,
//   `started_at_time` → `started_at`, `completed_at_time` → `completed_at`; its indexes are
//   named after the table and their columns.
// - Postgres: its key and id sequence lose the `_at2` of the table's old name, where a
//   database has it (down leaves them).
// error_reports
// - `guild` → `guild_id`.
// usage_daily, stats_daily
// - `shard` → `process`: it's the index of the bot process that wrote the row (each process
//   holds several shards).
//
// The values are copied a batch of rows at a time, into new columns, before the old ones
// are dropped. down: the old columns and names come back, with the values in their old
// form.

/** @typedef {import("knex").Knex} Knex */

const BATCH = 500;

/** @param {Knex} knex */
function isPostgres(knex) {
	/** @type {import("knex").Knex.Client} */
	const client = knex.client;
	return client.config.client === "pg";
}

/** A json column's value: SQLite returns the text, Postgres the parsed value. */
function json(/** @type {unknown} */ value) {
	if (value == null || value === "") return undefined;
	if (typeof value !== "string") return /** @type {unknown} */ (value);
	try {
		return /** @type {unknown} */ (JSON.parse(value));
	} catch {
		return undefined;
	}
}

/**
 * Each row of `guilds` with a value in one of `columns`, a batch at a time: `change` gives
 * the columns to update, or undefined.
 * @param {Knex} knex
 * @param {string[]} columns
 * @param {(row: Record<string, unknown>) => Record<string, unknown> | undefined} change
 */
async function eachGuild(knex, columns, change) {
	let after = "";
	for (;;) {
		/** @type {Record<string, unknown>[]} */
		const rows = await knex("guilds")
			.where("id", ">", after)
			.andWhere((q) => {
				for (const c of columns) void q.orWhereNotNull(c);
			})
			.orderBy("id")
			.limit(BATCH)
			.select("id", ...columns);
		if (!rows.length) return;
		for (const row of rows) {
			const update = change(row);
			if (update)
				await knex("guilds").where({ id: row.id }).update(update);
		}
		after = String(rows[rows.length - 1]?.id);
	}
}

/** pinbottom's keys in each channel's entry: old → new */
const PIN_KEYS = {
	pinBottom: "message",
	pinBottomMentions: "mentions",
	pinBottomDesign: "design",
	lastestPinBottom: "lastCopy",
};
/** the welcome and goodbye messages' keys: old → new */
const EVENT_KEYS = { userJoin: "welcome", userLeave: "goodbye" };
/** @param {Record<string, string>} o */
const invert = (o) =>
	Object.fromEntries(Object.entries(o).map(([k, v]) => [v, k]));

/**
 * `o` with its keys renamed by `keys` (others kept).
 * @param {Record<string, unknown>} o
 * @param {Record<string, string>} keys
 */
const rename = (o, keys) =>
	Object.fromEntries(
		Object.entries(o).map(([k, v]) => [
			Object.hasOwn(keys, k) ? keys[k] : k,
			v,
		]),
	);

/**
 * A JSON object with its keys renamed by `keys` (others kept), or with each of its entries'
 * keys renamed (`perEntry`, for a map by channel), as text; undefined if it's unset or
 * unreadable (left as it is).
 * @param {unknown} stored
 * @param {Record<string, string>} keys
 * @param {boolean} perEntry
 */
function renamedKeys(stored, keys, perEntry) {
	const all = json(stored);
	if (!isObject(all)) return undefined;
	if (!perEntry) return JSON.stringify(rename(all, keys));
	return JSON.stringify(
		Object.fromEntries(
			Object.entries(all).map(([channel, entry]) => [
				channel,
				isObject(entry) ? rename(entry, keys) : entry,
			]),
		),
	);
}

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** the ticket settings' keys: old (in `main`) → new */
const TICKET_KEYS = {
	joinmsg: "welcome",
	joinmsgMentions: "welcomeMentions",
	joinmsgDesign: "welcomeDesign",
	logs: "logsChannel",
	deletetime: "deleteAfter",
	enable_assignment: "claiming",
	messages: "texts",
	creator_cannot_close: "creatorCannotClose",
	dm_on_close: "dmOnClose",
};
/** the ticket texts' keys: old → new */
const TICKET_TEXT_KEYS = { doublejoin: "alreadyOpen", selfassign: "claimed" };

/**
 * The ticket settings `{main: {…}}` as the settings themselves with the new keys, or back
 * (`back`); undefined if they're unset or unreadable.
 * @param {unknown} stored
 * @param {boolean} back
 */
function ticketSettings(stored, back) {
	const all = json(stored);
	if (!isObject(all)) return undefined;
	if (back) {
		const main = rename(all, invert(TICKET_KEYS));
		if (typeof main.logs === "string") main.logs = { pretty: main.logs };
		if (isObject(main.messages))
			main.messages = rename(main.messages, invert(TICKET_TEXT_KEYS));
		return JSON.stringify({ main });
	}
	const out = rename(isObject(all.main) ? all.main : {}, TICKET_KEYS);
	const logs = out.logsChannel;
	if (isObject(logs) && typeof logs.pretty === "string")
		out.logsChannel = logs.pretty;
	else delete out.logsChannel;
	if (isObject(out.texts)) out.texts = rename(out.texts, TICKET_TEXT_KEYS);
	return JSON.stringify(out);
}

/** the quickrank settings' keys: old → new */
const QUICKRANK_KEYS = {
	nameAlias: "byName",
	timeAlias: "byTime",
	emojiAlias: "byEmoji",
	providesAlias: "alsoGives",
};
/** a time's comparison: old `ltgt` → new `when` */
const WHEN = { "<": "under", ">": "over" };

/**
 * The quickrank settings with the new keys and shapes, or back (`back`); undefined if
 * they're unset or unreadable. Parts that don't have the expected shape are kept as they
 * are.
 * @param {unknown} stored
 * @param {boolean} back
 */
function quickrankSettings(stored, back) {
	const all = json(stored);
	if (!isObject(all)) return undefined;
	const out = rename(all, back ? invert(QUICKRANK_KEYS) : QUICKRANK_KEYS);
	const [times, emojis, also] = back
		? ["timeAlias", "emojiAlias", "providesAlias"]
		: ["byTime", "byEmoji", "alsoGives"];
	/** @type {Record<string, string>} */
	const when = back ? invert(WHEN) : WHEN;
	/** @param {unknown} v */
	const roleOf = (v) =>
		isObject(v) && typeof v.role === "string" ? v.role : v;
	/** @param {unknown} v */
	const wrapped = (v) => (typeof v === "string" ? { role: v } : v);
	/**
	 * @param {unknown} o
	 * @param {(v: unknown) => unknown} f
	 */
	const mapValues = (o, f) =>
		isObject(o)
			? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]))
			: o;
	if (Array.isArray(out[times]))
		out[times] = out[times].map((/** @type {unknown} */ t) => {
			if (!isObject(t)) return t;
			const { [back ? "when" : "ltgt"]: was, ...rest } = t;
			return typeof was === "string" && Object.hasOwn(when, was)
				? { ...rest, [back ? "ltgt" : "when"]: when[was] }
				: t;
		});
	if (out[emojis] !== undefined)
		out[emojis] = mapValues(out[emojis], back ? wrapped : roleOf);
	if (out[also] !== undefined)
		out[also] = mapValues(out[also], (list) =>
			Array.isArray(list) ? list.map(back ? wrapped : roleOf) : list,
		);
	return JSON.stringify(out);
}

/**
 * Each ticket panel's stored state (the ticket settings) with the new keys, or back.
 * @param {Knex} knex
 * @param {boolean} back
 */
async function ticketPanels(knex, back) {
	let after = 0;
	for (;;) {
		/** @type {{ id: number | string, state: unknown }[]} */
		const rows = await knex("elements")
			.where({ kind: "TICKETS" })
			.andWhere("id", ">", after)
			.orderBy("id")
			.limit(BATCH)
			.select("id", "state");
		if (!rows.length) return;
		for (const row of rows) {
			const state = ticketSettings(row.state, back);
			if (state !== undefined)
				await knex("elements").where({ id: row.id }).update({ state });
		}
		after = Number(rows[rows.length - 1]?.id);
	}
}

/** [table, old name, new name] */
const RENAMED = [
	["guilds", "channeloptions", "pinbottom"],
	["guilds", "events", "member_messages"],
	["timed_events", "time", "due_at"],
	["timed_events", "for_guild", "guild_id"],
	["timed_events", "created_time", "created_at"],
	["timed_events", "started_at_time", "started_at"],
	["timed_events", "completed_at_time", "completed_at"],
	["error_reports", "guild", "guild_id"],
	["usage_daily", "shard", "process"],
	["stats_daily", "shard", "process"],
];

/** timed_events' indexes: [old name, new name, columns, method] */
const INDEXES = [
	["idx_search", "idx_timed_events_search", ["search"], "hash"],
	["idx_for_guild", "idx_timed_events_guild_id", ["guild_id"], "hash"],
	["idx_time", "idx_timed_events_due_at", ["due_at"], "btree"],
	[
		"idx_time_and_completed",
		"idx_timed_events_due_at_completed",
		["due_at", "completed"],
		"btree",
	],
];

/** @param {Knex} knex */
exports.up = async (knex) => {
	await knex.schema.alterTable("guilds", (t) => {
		t.boolean("fun_enabled_bool");
		t.string("speedrun_game");
		t.string("speedrun_category");
		t.string("manage_bot_role", 30);
	});
	await eachGuild(
		knex,
		[
			"fun_enabled",
			"speedrun",
			"managebotrole",
			"channeloptions",
			"events",
			"ticket",
			"quickrank",
		],
		(row) => {
			/** @type {Record<string, unknown>} */
			const update = {};
			const pins = renamedKeys(row.channeloptions, PIN_KEYS, true);
			if (pins !== undefined) update.channeloptions = pins;
			const events = renamedKeys(row.events, EVENT_KEYS, false);
			if (events !== undefined) update.events = events;
			const ticket = ticketSettings(row.ticket, false);
			if (ticket !== undefined) update.ticket = ticket;
			const quickrank = quickrankSettings(row.quickrank, false);
			if (quickrank !== undefined) update.quickrank = quickrank;
			if (row.fun_enabled === "false") update.fun_enabled_bool = false;
			if (typeof row.speedrun === "string") {
				const [game, category] = row.speedrun.split(", ");
				if (game && category) {
					update.speedrun_game = game;
					update.speedrun_category = category;
				}
			}
			const bot = json(row.managebotrole);
			if (
				bot &&
				typeof bot === "object" &&
				"role" in bot &&
				typeof bot.role === "string" &&
				bot.role
			)
				update.manage_bot_role = bot.role;
			return Object.keys(update).length ? update : undefined;
		},
	);
	await ticketPanels(knex, false);
	await knex.schema.alterTable("guilds", (t) => {
		t.dropColumn("fun_enabled");
		t.dropColumn("speedrun");
		t.dropColumn("managebotrole");
	});
	await knex.schema.alterTable("guilds", (t) => {
		t.renameColumn("fun_enabled_bool", "fun_enabled");
	});

	for (const [table, from, to] of RENAMED)
		await knex.schema.alterTable(table, (t) => {
			t.renameColumn(from, to);
		});
	await renameIndexes(knex, false);
	// a database made before the baseline: the names from when the table was timed_events_at2
	if (
		isPostgres(knex) &&
		(await knex("pg_constraint")
			.where({ conname: "timed_events_at2_pkey" })
			.first())
	) {
		await knex.raw(
			"ALTER TABLE timed_events RENAME CONSTRAINT timed_events_at2_pkey TO timed_events_pkey",
		);
		await knex.raw(
			"ALTER SEQUENCE timed_events_at2_id_seq RENAME TO timed_events_id_seq",
		);
	}
};

/**
 * timed_events' indexes to their new names, or back. Postgres renames them; SQLite can't,
 * so they're made again.
 * @param {Knex} knex
 * @param {boolean} back
 */
async function renameIndexes(knex, back) {
	for (const [oldName, newName, columns, method] of INDEXES) {
		const from = String(back ? newName : oldName);
		const to = String(back ? oldName : newName);
		const cols = /** @type {string[]} */ (columns).map((c) =>
			back && c === "guild_id"
				? "for_guild"
				: back && c === "due_at"
					? "time"
					: c,
		);
		if (isPostgres(knex))
			await knex.raw("ALTER INDEX ?? RENAME TO ??", [from, to]);
		else {
			await knex.raw("DROP INDEX ??", [from]);
			await knex.schema.alterTable("timed_events", (t) => {
				t.index(cols, to, String(method));
			});
		}
	}
	// the partial index keeps its name; its column is renamed with the table's
}

/** @param {Knex} knex */
exports.down = async (knex) => {
	for (const [table, from, to] of [...RENAMED].reverse())
		await knex.schema.alterTable(table, (t) => {
			t.renameColumn(to, from);
		});
	await renameIndexes(knex, true);
	await ticketPanels(knex, true);

	await knex.schema.alterTable("guilds", (t) => {
		t.renameColumn("fun_enabled", "fun_enabled_bool");
	});
	await knex.schema.alterTable("guilds", (t) => {
		t.string("fun_enabled", 10);
		t.string("speedrun");
		t.json("managebotrole");
	});
	await eachGuild(
		knex,
		[
			"fun_enabled_bool",
			"speedrun_game",
			"speedrun_category",
			"manage_bot_role",
			"channeloptions",
			"events",
			"ticket",
			"quickrank",
		],
		(row) => {
			/** @type {Record<string, unknown>} */
			const update = {};
			const ticket = ticketSettings(row.ticket, true);
			if (ticket !== undefined) update.ticket = ticket;
			const quickrank = quickrankSettings(row.quickrank, true);
			if (quickrank !== undefined) update.quickrank = quickrank;
			const pins = renamedKeys(
				row.channeloptions,
				invert(PIN_KEYS),
				true,
			);
			if (pins !== undefined) update.channeloptions = pins;
			const events = renamedKeys(row.events, invert(EVENT_KEYS), false);
			if (events !== undefined) update.events = events;
			// SQLite: 0 or 1
			const fun = row.fun_enabled_bool;
			if (fun != null)
				update.fun_enabled =
					fun === false || fun === 0 ? "false" : "true";
			const game = row.speedrun_game;
			const category = row.speedrun_category;
			if (typeof game === "string" && typeof category === "string")
				update.speedrun = `${game}, ${category}`;
			if (row.manage_bot_role != null)
				update.managebotrole = JSON.stringify({
					role: row.manage_bot_role,
				});
			return Object.keys(update).length ? update : undefined;
		},
	);
	await knex.schema.alterTable("guilds", (t) => {
		t.dropColumn("fun_enabled_bool");
		t.dropColumn("speedrun_game");
		t.dropColumn("speedrun_category");
		t.dropColumn("manage_bot_role");
	});
};
