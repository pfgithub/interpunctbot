import type { Knex } from "knex";
import { globalKnex } from "./knex";
import { nullProto } from "../lib/safekeys";
import { logError } from "../bot/events/error-channel";
import { log } from "../observability/log";
import type { AllowedMentions } from "../lib/mentions";

type GuildData = { [key in keyof Fields]?: Fields[key] };

type AutodeleteInfo = {
	prefix: { prefix: string };
	user: { user: Snowflake };
	channel: { channel: Snowflake };
	role: { role: Snowflake };
	counting: { channel: Snowflake };
	textonly: { channel: Snowflake };
	/**
	 * A rule from the autodelete panel's parts: where, whose and which messages. The other
	 * kinds are the old commands' (the panel changes one into this when it's edited).
	 */
	match: {
		/** channels and categories; empty: every channel */
		channels: Snowflake[];
		/** whose messages: these users and members with these roles; both empty: anyone's */
		users: Snowflake[];
		roles: Snowflake[];
		messages: MatchMessages;
	};
};
/** Which messages a match rule deletes: every one, chat (no link, file or embed), or
 * the ones starting with one of the prefixes. */
export type MatchMessages =
	| { type: "all" }
	| { type: "textonly" }
	| { type: "prefix"; prefixes: string[] };
export type AutodeleteDuration =
	| number
	| {
			type: "autoreact";
			reactions: string[];
	  }
	| {
			type: "autopublish";
	  };
type OneAutodeleteRule<key extends keyof AutodeleteInfo> = {
	type: key;
	duration: AutodeleteDuration;
	apply_roles?: {
		exclude: Snowflake[];
		include_only: Snowflake[];
	};
	/**
	 * user, role and prefix rules: the channels the rule deletes in (none or empty: every
	 * channel). Channel rules have their one channel.
	 */
	only_channels?: Snowflake[];
	/**
	 * Channels where the rule is paused because the bot lacks Manage Messages there
	 * (src/bot/features/autodelete/pause.ts). It resumes by itself on a match once the bot has it again.
	 */
	paused_channels?: Snowflake[];
	/** turned off in the autodelete panel: the rule is kept, and deletes nothing */
	disabled?: boolean;
};
export type AutodeleteRule = {
	[key in keyof AutodeleteInfo]: AutodeleteInfo[key] &
		OneAutodeleteRule<key> & { id: number };
}[keyof AutodeleteInfo];
export type AutodeleteRuleNoID = {
	[key in keyof AutodeleteInfo]: AutodeleteInfo[key] &
		OneAutodeleteRule<key> & { id?: number };
}[keyof AutodeleteInfo];

type CustomCommand =
	| { type: "list"; pastebin: string }
	/** `text`: the reply, or a design's texts one per line (lists show it); `design`: a fancy one (design.ts) */
	| { type: "command"; text: string; design?: unknown[] }
	| { type: "sendpanel"; guild_command_name: string };
type CustomCommandsFieldRaw = { [key: string]: string | CustomCommand };
export type CustomCommandsField = { [key: string]: CustomCommand };

type AutodeleteField = {
	rules: AutodeleteRule[];
	nextID: number;
};
type Snowflake = string;
export type QuickrankField = {
	nameAlias: { [safeLCName: string]: { name: string; role: Snowflake } };
	timeAlias: { ms: number; ltgt: "<" | ">"; role: Snowflake }[];
	emojiAlias: { [key: string]: { role: Snowflake } };
	providesAlias: { [roleID: string]: { role: Snowflake }[] };
	managerRole?: Snowflake;
};
export type Event =
	| {
			action: "none";
			/**
			 * an unfinished or turned-off message the welcome panel keeps (its text, its
			 * channel), to show and edit again; nothing is posted
			 */
			kept?: {
				message: string;
				channel?: string;
				mentions?: AllowedMentions;
				design?: unknown[];
			};
	  }
	| {
			action: "message";
			message: string;
			channel: string;
			/** What `message` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
			mentions?: AllowedMentions;
			/**
			 * UX proposal: a fancy message made on the website (components v2 JSON, checked
			 * when read); `message` is then its texts, one per line
			 */
			design?: unknown[];
	  };
type Events = {
	userJoin?: Event;
	userLeave?: Event;
};
export type TicketMessageType =
	// clicking the join button when you already have a ticket
	| "doublejoin"
	// assigning the ticket to yourself
	| "selfassign";
export type TicketConfig = {
	main: {
		/// category id
		category?: Snowflake;
		/// message id (globally unique but channel is included for resolution if necessary)
		invitation?: { channel: string; message: string };
		joinmsg?: string;
		/** What `joinmsg` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
		joinmsgMentions?: AllowedMentions;
		/** a fancy welcome message (design.ts); `joinmsg` then holds its texts, one per line */
		joinmsgDesign?: unknown[];
		logs?: { uploads_2: undefined | Snowflake; pretty: Snowflake };
		transcripts?: Snowflake;
		/// autodelete ms
		autoclose?: number;
		/// time to delete ms
		deletetime?: number;
		ping?: string;
		/** What `ping` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
		pingMentions?: AllowedMentions;
		enable_assignment?: boolean;
		// {Mention} is mention, {Name} is name
		messages?: { [key in TicketMessageType]?: string };

		creator_cannot_close?: boolean; // double negative, enjoyable
		dm_on_close?: boolean;
		/** asked in a form when a member opens a ticket; the answer starts the ticket */
		question?: string;
		/** the Open a ticket button the ticket panel posted last */
		button?: { channel: string; message: string };
	};
};

const cache: Map<string, GuildData> = new Map();
/** guild id → its row being loaded (getOrLoadData) */
const loading = new Map<string, Promise<Fields>>();
/**
 * guild id → how often its cache was dropped. An instance made before a drop may hold the
 * old row, so it doesn't write the cache any more (see `cached`).
 */
const generations = new Map<string, number>();
function dropCache(guildId: string): void {
	cache.delete(guildId);
	loading.delete(guildId);
	generations.set(guildId, (generations.get(guildId) ?? 0) + 1);
}

/** Fields kept in the process-wide cache once read; the others come from the row each instance loads. */
const shouldCache: { [field: string]: boolean | undefined } = {
	prefix: true,
	logging: true,
	rankmojiChannel: true,
	autodelete: true,
	quickrank: true,
	managebotrole: true,
	channeloptions: true,
	ticket: true,
	// the welcome and goodbye messages, read on every member join and leave
	events: true,
};

export function tryParse<T>(json: string | undefined, defaultValue: T): T {
	if (!json) {
		return defaultValue;
	}
	// knex's SQLite driver returns json columns as strings, its Postgres driver already decoded
	if (typeof json !== "string") return json;
	try {
		return JSON.parse(json) as T;
	} catch (e) {
		// don't log the value: it's server configuration
		log.error("JSON parse failed", { chars: json.length });
		logError(new Error(`Malformed JSON (${json.length} chars)`));
		return defaultValue;
	}
}

type Fields = {
	id: string;
	prefix: string;
	searchablePastebins?: string;
	logging?: string;
	quotes?: string;
	nameScreening?: string;
	unknownCommandMessages?: string;
	failedPrecheckMessages?: string;
	channel_spacing?: string;
	speedrun?: string; // "gameID, categoryID"
	welcome?: string;
	goodbye?: string;
	funEnabled?: string;
	rankmojiChannel: string;
	autodelete?: string;
	autodelete_limit?: number;
	quickrank?: string;
	quickrank_limit?: number;
	events?: string;
	nameScreening2?: string;
	managebotrole?: string;
	channeloptions?: string;
	ticket?: string;
};

type JSONFields = {
	searchablePastebins: CustomCommandsFieldRaw;
	nameScreening: NameScreeningField;
	nameScreening2: NameScreeningField;
	autodelete: AutodeleteField;
	quickrank: QuickrankField;
	events: Events;
	managebotrole: { role: Snowflake };
	channeloptions: { [key: string]: ChannelOptions };
	ticket: TicketConfig;
};
type BooleanFields = {
	logging: boolean;
	channel_spacing: boolean;
	funEnabled: boolean;
};
type NameScreeningField = string[];
type ChannelOptions = {
	pinBottom?: string;
	/** What `pinBottom` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
	pinBottomMentions?: AllowedMentions;
	/** The last pinbottom message sent (the misspelling is the stored JSON key). */
	lastestPinBottom?: Snowflake;
};

/** The custom commands from the `quotes` column and the `searchablePastebins` JSON. */
function customCommandsFrom(
	quoteList: string | undefined,
	otherLists: CustomCommandsFieldRaw,
): CustomCommandsField {
	// the `quotes` column is the `quote` list unless searchablePastebins has its own
	if (quoteList && !otherLists.quote) {
		otherLists.quote = quoteList;
	}
	// null-prototype: names are user-chosen and looked up by user text
	const finalres: CustomCommandsField = nullProto<CustomCommandsField>();
	for (const [k, v] of Object.entries(otherLists)) {
		if (typeof v === "string") {
			finalres[k] = { type: "list", pastebin: v };
		} else {
			finalres[k] = v;
		}
	}
	return finalres;
}

/** The quickrank settings of a server that hasn't set any. */
function quickrankDefault(): QuickrankField {
	return { nameAlias: {}, timeAlias: [], emojiAlias: {}, providesAlias: {} };
}
/** The stored quickrank settings, with what older ones lack filled in. */
function quickrankFrom(res: QuickrankField): QuickrankField {
	if (!res.providesAlias) res.providesAlias = {};
	// null-prototype: nameAlias is looked up by user text (`ip!rank name`)
	res.nameAlias = nullProto(res.nameAlias);
	res.emojiAlias = nullProto(res.emojiAlias);
	res.providesAlias = nullProto(res.providesAlias);
	return res;
}

/** The ticket settings of a server that hasn't set any. */
function ticketDefault(): TicketConfig {
	return {
		main: {
			dm_on_close: true, // defaults to true if tickets haven't been configured
		},
	};
}

/**
 * The welcome and goodbye messages: the `events` JSON, or for a server set up by the old
 * bot, its `welcome` and `goodbye` columns as messages for the system messages channel.
 */
function eventsFrom(
	events: Events,
	welcomeMessage: string | undefined,
	goodbyeMessage: string | undefined,
): Events {
	if (!events.userLeave) {
		if (goodbyeMessage) {
			const updmessage = goodbyeMessage
				.split("%s")
				.join("{Name}")
				.split("@s")
				.join("{Mention}");
			events.userLeave = {
				action: "message",
				message: updmessage,
				channel: "{SystemMessagesChannel}",
			};
		} else {
			// stored with the next change, so the goodbye column isn't read again
			events.userLeave = { action: "none" };
		}
	}
	if (!events.userJoin) {
		if (welcomeMessage) {
			const updmessage = welcomeMessage
				.split("%s")
				.join("{Name}")
				.split("@s")
				.join("{Mention}");
			events.userJoin = {
				action: "message",
				message: updmessage,
				channel: "{SystemMessagesChannel}",
			};
		} else {
			events.userJoin = { action: "none" };
		}
	}
	return events;
}

/** R, unless it's a promise (then never: the callback must not be async). */
export type NotPromise<R> = R extends PromiseLike<unknown> ? never : R;

/**
 * One guild's settings: its row in `guilds`, with a process-wide cache of the `shouldCache`
 * fields. An instance lives for one handler; it loads the row once (`_data`).
 *
 * A handler still running when the guild's data is deleted (at least 10 minutes after the
 * bot was removed, src/db/guild-deletion.ts) can write into a row that is gone. On an instance
 * that hadn't loaded the row, `_set` and `updateJson` (and the update methods over it)
 * create it again with that one field (until the next removal deletes it). On one that
 * had, `_set` changes nothing, and `updateJson` throws: its caller's error report is an
 * `error_reports` row (ids only, purged after 30 days).
 */
class Database {
	guild: string;
	_data?: Fields;
	/** the guild's cache generation when this instance was made */
	private readonly generation: number;
	/**
	 * Drop what this process cached for a guild. Called when the bot leaves or joins it: its
	 * data may be deleted meanwhile by another process (the pending-deletion sweep runs in
	 * process 0), and a re-invited guild must be read from the database again. Instances made
	 * before this don't write the cache any more.
	 */
	static forget(guildId: string): void {
		dropCache(guildId);
	}
	/**
	 * The guild's entry in the process cache, made again if it was forgotten meanwhile; for an
	 * instance made before the guild was forgotten, a scratch object that isn't the cache.
	 */
	private get cached(): GuildData {
		if ((generations.get(this.guild) ?? 0) !== this.generation) return {};
		let entry = cache.get(this.guild);
		if (!entry) cache.set(this.guild, (entry = {}));
		return entry;
	}
	constructor(guildId: string) {
		this.guild = guildId;
		this._data = undefined;
		this.generation = generations.get(guildId) ?? 0;
		if (!cache.has(this.guild)) {
			cache.set(this.guild, {});
		}
	}
	/**
	 * The bot was removed from the guild: delete everything stored for it (see the privacy
	 * policy). `onlyIf` runs first in the same transaction; if it returns false nothing is
	 * deleted and this returns false.
	 */
	async deleteAllData(
		onlyIf?: (trx: Knex.Transaction) => Promise<boolean>,
	): Promise<boolean> {
		dropCache(this.guild);
		const guild = this.guild;
		const deleted = await globalKnex!.transaction(async (trx) => {
			if (onlyIf && !(await onlyIf(trx))) return false;
			await trx("guilds").where({ id: guild }).del();
			// server panels (personal panels are owned by a user id and stay)
			await trx("panels").where({ owner_id: guild }).del();
			await trx("timed_events_at2").where({ for_guild: guild }).del();
			await trx("error_reports").where({ guild }).del();
			// legacy tables, no longer written but may still hold rows from old versions
			await trx("channels").where({ guildID: guild }).del();
			await trx("channeloptions").where({ guildID: guild }).del();
			return true;
		});
		// a load that ran during the transaction may have cached the old row
		dropCache(this.guild);
		return deleted;
	}
	/** The guild's row, loaded once per instance (and created if it doesn't exist yet). */
	async getOrLoadData(): Promise<Fields> {
		if (this._data) {
			return this._data;
		}
		// Several handlers of one message (the command path and the raw-event autodelete
		// rules) load the same guild's row: share one load while it's in flight.
		let pending = loading.get(this.guild);
		if (!pending) {
			const load: Promise<Fields> = this.loadData().finally(() => {
				if (loading.get(this.guild) === load)
					loading.delete(this.guild);
			});
			loading.set(this.guild, (pending = load));
		}
		this._data = await pending;
		return this._data;
	}
	private async loadData(): Promise<Fields> {
		const select = async () =>
			(await globalKnex!("guilds").where({ id: this.guild }))[0] as
				Fields | undefined;
		let data = await select();
		if (!data) {
			// Several handlers can load a new guild at once (on Postgres they raced and one
			// failed with a duplicate key). The insert is idempotent; then read the row back,
			// whoever created it.
			const [inserted] = (await globalKnex!("guilds")
				.insert({ id: this.guild, prefix: "ip!" })
				.onConflict("id")
				.ignore()
				.returning("*")) as Fields[];
			data = inserted ?? (await select());
			if (!data)
				throw new Error(
					`no db entry was found for guild id ${this.guild}`,
				);
		}
		return data;
	}
	async _get<Name extends keyof Fields>(name: Name): Promise<Fields[Name]> {
		if (
			cache.has(this.guild) &&
			cache.get(this.guild)![name] !== undefined
		) {
			return cache.get(this.guild)![name]!;
		}
		const data = await this.getOrLoadData();
		if (shouldCache[name]) {
			// two concurrent reads both write the same value here
			this.cached[name] = data[name];
		}
		return data[name];
	}
	async _set<Name extends keyof Fields>(
		name: Name,
		value: Fields[Name],
	): Promise<void> {
		const update = () =>
			globalKnex!("guilds")
				.where({ id: this.guild })
				.update({ [name]: value });
		if (!(await update())) {
			// no settings row yet: create it (getOrLoadData inserts one), then update it
			await this.getOrLoadData();
			await update();
		}
		if (shouldCache[name]) {
			this.cached[name] = value;
		}
		if (this._data) {
			// so a get on this instance after a set returns the new value
			this._data[name] = value;
		}
	}
	async _getJson<Name extends keyof JSONFields>(
		name: Name,
		defaultValue: JSONFields[Name],
	): Promise<JSONFields[Name]> {
		return tryParse(await this._get(name), defaultValue);
	}
	async _setJson<Name extends keyof JSONFields>(
		name: Name,
		newValue: JSONFields[Name] | null | undefined,
	): Promise<void> {
		if (newValue == null) {
			return await this._set(name, null as unknown as undefined);
		}
		await this._set(name, JSON.stringify(newValue));
	}
	async _getBool<Name extends keyof BooleanFields>(
		name: Name,
		defaultValue: BooleanFields[Name],
	): Promise<BooleanFields[Name]> {
		let val = await this._get(name);
		if (!val) {
			val = defaultValue.toString();
		}
		return val === "true";
	}
	async _setBool<Name extends keyof BooleanFields>(
		name: Name,
		newValue: BooleanFields[Name],
	): Promise<void> {
		await this._set(name, newValue.toString());
	}

	async getPrefix(): Promise<string> {
		return (await this._get(`prefix`)) || "ip!";
	}
	async setPrefix(newPrefix: string): Promise<void> {
		await this._set("prefix", newPrefix);
	}
	async getCustomCommands(): Promise<CustomCommandsField> {
		return customCommandsFrom(
			await this._get(`quotes`),
			await this._getJson("searchablePastebins", {}),
		);
	}
	/**
	 * updateJson for the custom commands, as getCustomCommands reads them. What's written
	 * has every entry in today's shape; a `quote` list in it takes precedence over the
	 * `quotes` column, which stays as it is.
	 */
	updateCustomCommands<R>(
		change: (commands: CustomCommandsField) => NotPromise<R>,
	): Promise<R> {
		return this.updateJsonFrom(
			"searchablePastebins",
			(row) =>
				customCommandsFrom(
					row.quotes,
					tryParse<CustomCommandsFieldRaw>(
						row.searchablePastebins,
						{},
					),
				),
			change,
		);
	}
	async getAutoban(): Promise<NameScreeningField> {
		const existingNameScreening = await this._getJson("nameScreening", []);
		return await this._getJson("nameScreening2", existingNameScreening);
	}
	/** updateJson for the autoban words, as getAutoban reads them. */
	updateAutoban<R>(
		change: (words: NameScreeningField) => NotPromise<R>,
	): Promise<R> {
		return this.updateJsonFrom(
			"nameScreening2",
			(row) =>
				tryParse<NameScreeningField>(
					row.nameScreening2,
					tryParse<NameScreeningField>(row.nameScreening, []),
				),
			change,
		);
	}
	async setAutoban(newAutoban: NameScreeningField): Promise<void> {
		return await this._setJson("nameScreening2", newAutoban);
	}
	/** the old bot manager role, read only to explain to its members why it stopped working */
	async getManageBotRole(): Promise<{ role: Snowflake }> {
		return await this._getJson("managebotrole", { role: "" });
	}
	async getAutodeleteLimit(): Promise<number> {
		return (await this._get("autodelete_limit")) || 30;
	}
	async setAutodeleteLimit(newLimit: number): Promise<void> {
		return await this._set("autodelete_limit", newLimit);
	}
	async getChannelOptions(): Promise<{ [key: string]: ChannelOptions }> {
		return await this._getJson("channeloptions", {});
	}
	async getAutodelete(): Promise<AutodeleteField> {
		return await this._getJson("autodelete", { rules: [], nextID: 1 });
	}
	/**
	 * Change a JSON setting: read, `change` and write in one transaction that holds the row
	 * (Postgres) or the database (SQLite), so changes made at the same time all land, unlike
	 * a `_getJson` then `_setJson`. `change` edits the value (a copy of `defaultValue` if the
	 * setting is unset) in place and returns what the caller gets; it runs inside the
	 * transaction, so it can't be async. A change that leaves the value as it was writes
	 * nothing (a refused command stores nothing). Throws if the guild's row is gone (its data
	 * was deleted since it was loaded): nothing is written then.
	 */
	updateJson<Name extends keyof JSONFields, R>(
		name: Name,
		defaultValue: JSONFields[Name],
		change: (value: JSONFields[Name]) => NotPromise<R>,
	): Promise<R> {
		return this.updateJsonFrom(
			name,
			// a copy: `change` edits the value, and the default is the caller's object
			(row) => tryParse(row[name], structuredClone(defaultValue)),
			change,
		);
	}
	/**
	 * updateJson for a setting whose value `read` makes from the row: one that also reads
	 * older columns or fills in missing parts, as its getter does. What `change` leaves is
	 * written to `name`.
	 */
	private async updateJsonFrom<T, R>(
		name: keyof JSONFields,
		read: (row: Fields) => T,
		change: (value: T) => NotPromise<R>,
	): Promise<R> {
		await this.getOrLoadData(); // the row exists
		const written = await globalKnex!.transaction(async (trx) => {
			const row = (await trx("guilds")
				.where({ id: this.guild })
				.forUpdate()
				.first()) as Fields | undefined;
			if (!row)
				throw new Error(
					`guild ${this.guild}: no settings row (its data was deleted)`,
				);
			const value = read(row);
			const before = JSON.stringify(value);
			const result = change(value);
			const text = JSON.stringify(value);
			if (text === before) return { result };
			await trx("guilds")
				.where({ id: this.guild })
				.update({ [name]: text });
			return { text, result };
		});
		if (written.text !== undefined) {
			if (shouldCache[name]) this.cached[name] = written.text;
			if (this._data) this._data[name] = written.text;
		}
		return written.result;
	}
	/** updateJson for the autodelete rules. */
	updateAutodelete<R>(
		change: (field: AutodeleteField) => NotPromise<R>,
	): Promise<R> {
		return this.updateJson("autodelete", { rules: [], nextID: 1 }, change);
	}
	async addAutodelete(
		rule: AutodeleteRuleNoID | AutodeleteRule,
	): Promise<number> {
		return await this.updateAutodelete((autodelete) => {
			if (!rule.id) rule.id = autodelete.nextID++;
			autodelete.rules.push(rule as AutodeleteRule);
			return rule.id;
		});
	}
	/** Pause or resume a rule in one channel; false if the rule is gone or nothing changed. */
	async setAutodeletePaused(
		id: number,
		channel: Snowflake,
		paused: boolean,
	): Promise<boolean> {
		return await this.updateAutodelete((autodelete) => {
			const rule = autodelete.rules.find((r) => r.id === id);
			if (!rule) return false;
			const current = rule.paused_channels ?? [];
			if (current.includes(channel) === paused) return false;
			const next = paused
				? [...current, channel]
				: current.filter((c) => c !== channel);
			if (next.length > 0) rule.paused_channels = next;
			else delete rule.paused_channels;
			return true;
		});
	}
	async removeAutodelete(id: number): Promise<boolean> {
		return await this.updateAutodelete((autodelete) => {
			const res = autodelete.rules.some((rule) => rule.id === id);
			autodelete.rules = autodelete.rules.filter(
				(rule) => rule.id !== id,
			);
			return res;
		});
	}
	async getQuickrank(): Promise<QuickrankField> {
		return quickrankFrom(
			await this._getJson("quickrank", quickrankDefault()),
		);
	}
	/** updateJson for the quickrank settings, as getQuickrank reads them. */
	updateQuickrank<R>(
		change: (quickrank: QuickrankField) => NotPromise<R>,
	): Promise<R> {
		return this.updateJsonFrom(
			"quickrank",
			(row) => quickrankFrom(tryParse(row.quickrank, quickrankDefault())),
			change,
		);
	}
	async getLogEnabled(): Promise<boolean> {
		return await this._getBool("logging", false);
	}
	async setLogEnabled(enabled: boolean): Promise<void> {
		return await this._set("logging", enabled.toString());
	}
	async ticketConfigured(): Promise<boolean> {
		const v = await this._get("ticket");
		return v != null;
	}
	async getTicket(): Promise<TicketConfig> {
		return await this._getJson("ticket", ticketDefault());
	}
	/** updateJson for the ticket settings. */
	updateTicket<R>(
		change: (ticket: TicketConfig) => NotPromise<R>,
	): Promise<R> {
		return this.updateJson("ticket", ticketDefault(), change);
	}
	async setTicket(ticket: TicketConfig | undefined): Promise<void> {
		return await this._setJson("ticket", ticket);
	}
	async getUnknownCommandMessages(): Promise<"always" | "admins" | "never"> {
		const value = await this._get("unknownCommandMessages");
		if (value === "true") {
			return "always";
		}
		if (value === "admins") {
			return "admins";
		}
		if (value === "false") {
			return "never";
		}
		return "always"; // default
	}
	async setUnknownCommandMessages(
		when: "always" | "admins" | "never",
	): Promise<void> {
		if (when === "always") {
			return await this._set("unknownCommandMessages", "true");
		}
		if (when === "admins") {
			return await this._set("unknownCommandMessages", "admins");
		}
		if (when === "never") {
			return await this._set("unknownCommandMessages", "false");
		}
	}
	async getCommandErrors(): Promise<"always" | "admins" | "never"> {
		const value = await this._get("failedPrecheckMessages");
		if (value === "true") {
			return "always";
		}
		if (value === "false") {
			return "admins";
		}
		if (value === "noone") {
			return "never";
		}
		return "always"; // default
	}
	async setCommandErrors(when: "always" | "admins" | "never"): Promise<void> {
		if (when === "always") {
			return await this._set("failedPrecheckMessages", "true");
		}
		if (when === "admins") {
			return await this._set("failedPrecheckMessages", "false");
		}
		if (when === "never") {
			return await this._set("failedPrecheckMessages", "noone");
		}
	}
	async getEvents(): Promise<Events> {
		const events = await this._getJson("events", {
			userJoin: undefined,
			userLeave: undefined,
		});
		return eventsFrom(
			events,
			events.userJoin ? undefined : await this._get("welcome"),
			events.userLeave ? undefined : await this._get("goodbye"),
		);
	}
	/** updateJson for the welcome and goodbye messages, as getEvents reads them. */
	updateEvents<R>(change: (events: Events) => NotPromise<R>): Promise<R> {
		return this.updateJsonFrom(
			"events",
			(row) =>
				eventsFrom(
					tryParse<Events>(row.events, {}),
					row.welcome,
					row.goodbye,
				),
			change,
		);
	}
	async getFunEnabled(): Promise<boolean> {
		return await this._getBool("funEnabled", true);
	}
	async setFunEnabled(value: boolean): Promise<void> {
		return await this._setBool("funEnabled", value);
	}
	async getSpeedrunDefault(): Promise<
		{ gameID: string; categoryID: string } | undefined
	> {
		const [gameID, categoryID] = (
			(await this._get("speedrun")) || ""
		).split(`, `);
		// unset or malformed: no ", " to split on
		if (gameID === undefined || !categoryID) {
			return undefined;
		}
		return { gameID: gameID, categoryID: categoryID };
	}
	async setSpeedrunDefault(
		gameID: string,
		categoryID: string,
	): Promise<void> {
		return await this._set("speedrun", `${gameID}, ${categoryID}`);
	}
	async disableSpeedrun(): Promise<void> {
		return await this._set("speedrun", null as unknown as undefined);
	}
}

export default Database;
