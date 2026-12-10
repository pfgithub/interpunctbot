/*

await db.getPrefix(guild.id, prefix)

*/

import { globalKnex } from "./db";
import { nullProto } from "./safekeys";
import { logError } from "..";
import { log } from "./log";
import type { AllowedMentions } from "./mentions";

type GuildData = { [key in keyof Fields]?: Fields[key] };

type AutodeleteInfo = {
	prefix: { prefix: string },
	user: { user: Snowflake },
	channel: { channel: Snowflake },
	role: { role: Snowflake },
	counting: { channel: Snowflake },
	textonly: { channel: Snowflake },
};
export type AutodeleteDuration =
	| number
	| {
			type: "autoreact",
			reactions: string[],
	  }
	| {
		type: "autopublish",
	};
type OneAutodeleteRule<key extends keyof AutodeleteInfo> = {
	type: key,
	duration: AutodeleteDuration,
	apply_roles?: {
		exclude: Snowflake[],
		include_only: Snowflake[],
	},
	/**
	 * Channels where the rule is paused because the bot lacks Manage Messages there
	 * (src/autodeletePause.ts). It resumes by itself on a match once the bot has it again.
	 */
	paused_channels?: Snowflake[],
};
export type AutodeleteRule = {
	[key in keyof AutodeleteInfo]: AutodeleteInfo[key] & OneAutodeleteRule<key> & {id: number};
}[keyof AutodeleteInfo];
export type AutodeleteRuleNoID = {
	[key in keyof AutodeleteInfo]: AutodeleteInfo[key] & OneAutodeleteRule<key> & {id?: number};
}[keyof AutodeleteInfo];

type CustomCommand =
	| { type: "list", pastebin: string }
	| { type: "command", text: string }
	| { type: "sendpanel", guild_command_name: string }
;
type CustomCommandsFieldRaw = { [key: string]: string | CustomCommand };
export type CustomCommandsField = { [key: string]: CustomCommand };

type AutodeleteField = {
	rules: AutodeleteRule[],
	nextID: number,
};
type Snowflake = string;
export type QuickrankField = {
	nameAlias: { [safeLCName: string]: { name: string, role: Snowflake } },
	timeAlias: { ms: number, ltgt: "<" | ">", role: Snowflake }[],
	emojiAlias: { [key: string]: { role: Snowflake } },
	providesAlias: { [roleID: string]: { role: Snowflake }[] },
	managerRole?: Snowflake,
};
export type Event =
	| {
			action: "none",
	  }
	| {
			action: "message",
			message: string,
			channel: string,
			/** What `message` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
			mentions?: AllowedMentions,
	  };
type Events = {
	userJoin?: Event,
	userLeave?: Event,
};
export type TicketMessageType =
	// clicking the join button when you already have a ticket
	| "doublejoin"
	// assigning the ticket to yourself
	| "selfassign"
;
export type TicketConfig = {
	main: {
		/// category id
		category?: Snowflake,
		/// message id (globally unique but channel is included for resolution if necessary)
		invitation?: { channel: string, message: string },
		joinmsg?: string,
		/** What `joinmsg` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
		joinmsgMentions?: AllowedMentions,
		logs?: { uploads_2: undefined | Snowflake, pretty: Snowflake },
		transcripts?: Snowflake,
		/// autodelete ms
		autoclose?: number,
		/// time to delete ms
		deletetime?: number,
		ping?: string,
		/** What `ping` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
		pingMentions?: AllowedMentions,
		enable_assignment?: boolean,
			// {Mention} is mention, {Name} is name
		messages?: {[key in TicketMessageType]?: string},

		creator_cannot_close?: boolean, // double negative, enjoyable
		dm_on_close?: boolean,
	},
};

const cache: Map<string, GuildData> = new Map();
/** guild id → its row being loaded (getOrLoadData) */
const loading = new Map<string, Promise<Fields>>();

const shouldCache: { [ey: string]: boolean | undefined } = {
	prefix: true,
	logging: true,
	rankmojiChannel: true,
	autodelete: true,
	quickrank: true, // why can't we just cache everything for now
	managebotrole: true,
	channeloptions: true,
	ticket: true,
};

export function tryParse<T>(json: string | undefined, defaultValue: T): T {
	if (!json) {
		return defaultValue;
	}
	if (typeof json !== "string") return json; // ? not sure why this is needed
	// the answer, from you in the future: it turns out that knex sqlite returns strings
	// but knex postgres returns json-decoded data… uuh
	try {
		return JSON.parse(json);
	} catch (e) {
		// don't log the value: it's server configuration
		log.error("JSON parse failed", {chars: json.length});
		logError(new Error(`Malformed JSON (${json.length} chars)`));
		return defaultValue;
	}
}

type Fields = {
	id: string,
	prefix: string,
	searchablePastebins?: string,
	logging?: string,
	quotes?: string,
	nameScreening?: string,
	unknownCommandMessages?: string,
	failedPrecheckMessages?: string,
	channel_spacing?: string,
	speedrun?: string, // "gameID, categoryID"
	welcome?: string,
	goodbye?: string,
	// pmonfailure?: string;
	funEnabled?: string,
	rankmojiChannel: string,
	autodelete?: string,
	autodelete_limit?: number,
	quickrank?: string,
	quickrank_limit?: number,
	events?: string,
	nameScreening2?: string,
	managebotrole?: string,
	channeloptions?: string,
	ticket?: string,
};

type JSONFields = {
	searchablePastebins: CustomCommandsFieldRaw,
	nameScreening: NameScreeningField,
	nameScreening2: NameScreeningField,
	autodelete: AutodeleteField,
	quickrank: QuickrankField,
	events: Events,
	managebotrole: { role: Snowflake },
	channeloptions: { [key: string]: ChannelOptions },
	ticket: TicketConfig,
};
type BooleanFields = {
	logging: boolean,
	channel_spacing: boolean,
	funEnabled: boolean,
};
type NameScreeningField = string[];
type ChannelOptions = {
	pinBottom?: string,
	/** What `pinBottom` may ping, decided when it was set (mentionsSetterCanSend). Unset for older configs. */
	pinBottomMentions?: AllowedMentions,
	lastestPinBottom?: Snowflake,
};
// type SpeedrunField = { gameID: string; categoryID: string };

// database should be initialized with every Info
class Database {
	guild: string;
	_data?: Fields;
	static get cache(): typeof cache {
	    return cache;
	}
	constructor(guildId: string) {
	    this.guild = guildId;
	    this._data = undefined;
	    if (!cache.has(this.guild)) {
	        cache.set(this.guild, {});
	    }
	}
	/** The bot was removed from the guild: delete everything stored for it (see the privacy policy). */
	async deleteAllData(): Promise<void> {
	    cache.delete(this.guild);
	    const guild = this.guild;
	    await globalKnex!.transaction(async trx => {
	        await trx("guilds").where({ id: guild }).del();
	        // server panels (personal panels are owned by a user id and stay)
	        await trx("panels").where({ owner_id: guild }).del();
	        await trx("timed_events_at2").where({ for_guild: guild }).del();
	        await trx("error_reports").where({ guild }).del();
	        // legacy tables, no longer written but may still hold rows from old versions
	        await trx("channels").where({ guildID: guild }).del();
	        await trx("channeloptions").where({ guildID: guild }).del();
	    });
	}
	async getOrLoadData(): Promise<Fields> {
	    // loads data into the this.data.
	    if (this._data) {
	        return this._data;
	    }
	    // Several handlers of one message (the command path and the raw-event autodelete
	    // rules) load the same guild's row: share one load while it's in flight.
	    let pending = loading.get(this.guild);
	    if (!pending) {
	        pending = this.loadData().finally(() => loading.delete(this.guild));
	        loading.set(this.guild, pending);
	    }
	    //eslint-disable-next-line require-atomic-updates
	    this._data = await pending;
	    return this._data;
	}
	private async loadData(): Promise<Fields> {

	    const select = async () => (await globalKnex!("guilds").where({ id: this.guild }))[0] as Fields | undefined;
	    let data = await select();
	    if (!data) {
	        // Several handlers can load a new guild at once (on Postgres they raced and one
	        // failed with a duplicate key). The insert is idempotent; then read the row back,
	        // whoever created it.
	        const [inserted] = await globalKnex!("guilds")
	            .insert({ id: this.guild, prefix: "ip!" })
	            .onConflict("id").ignore()
	            .returning("*") as Fields[];
	        data = inserted ?? await select();
	        if (!data) throw new Error(`no db entry was found for guild id ${this.guild}`);
	    }
	    return data;
	}
	async _get<Name extends keyof Fields>(name: Name): Promise<Fields[Name]> {
	    // returns a string
	    // if (shouldCache[name]) {
	    if (
	        cache.has(this.guild) &&
			cache.get(this.guild)![name] !== undefined
	    ) {
	        return cache.get(this.guild)![name]!;
	    }
	    // }
	    const data = await this.getOrLoadData();
	    if (shouldCache[name]) {
			//eslint-disable-next-line require-atomic-updates
			cache.get(this.guild)![name] = data[name]; // if two of these happen at once, the cache could get written to twice at a time. that is (probably) fine
	    }
	    return data[name];
	}
	async _set<Name extends keyof Fields>(name: Name, value: Fields[Name]): Promise<void> {
	    // value is a string // we need an updateMany function
	    const update = () => globalKnex!("guilds")
	        .where({ id: this.guild })
	        .update({ [name]: value });
	    if (!await update()) {
	        // no settings row yet: create it (getOrLoadData inserts one), then update it
	        await this.getOrLoadData();
	        await update();
	    }
	    if (shouldCache[name]) {
			cache.get(this.guild)![name] = value;
	    }
	    if (this._data) {
	        // it doesn't really matter if we update data or not because we will probably be forgotten about immediately after this, but whatever makes it so you can .setPrefix() then .getPrefix() and print the new result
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
		if(newValue == null) {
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
	async getEmojiRankChannel(): Promise<string | undefined> {
	    return (await this._get(`rankmojiChannel`)) || "";
	}
	async setEmojiRankChannel(newChannel: string): Promise<void> {
	    await this._set("rankmojiChannel", newChannel);
	}
	async getCustomCommands(): Promise<CustomCommandsField> {
	    const quoteList = await this._get(`quotes`);
	    const otherLists = await this._getJson("searchablePastebins", {}); // here is where we could actually update the database to store everything in searchablepastebins instead of quotes... maybe later
	    if (quoteList && !otherLists.quote) {
	        otherLists.quote = quoteList;
	    } // otherlists.quote OVERRIDES QUOTE!!!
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
	async setCustomCommands(newLists: CustomCommandsField): Promise<void> {
	    await this._setJson("searchablePastebins", newLists); // otherlists.quote overrides quote therefore we don't need to parse out and set quote
	}
	async getAutoban(): Promise<NameScreeningField> {
	    const existingNameScreening = await this._getJson("nameScreening", []);
	    return await this._getJson("nameScreening2", existingNameScreening);
	}
	async setAutoban(newAutoban: NameScreeningField): Promise<void> {
	    return await this._setJson("nameScreening2", newAutoban);
	}
	async getManageBotRole(): Promise<{ role: Snowflake }> {
	    return await this._getJson("managebotrole", { role: "" });
	}
	async setManageBotRole(nmbr: Snowflake): Promise<void> {
	    await this._setJson("managebotrole", { role: nmbr });
	}
	async getAutodeleteLimit(): Promise<number> {
	    return (await this._get("autodelete_limit")) || 30;
	}
	async setAutodeleteLimit(newLimit: number): Promise<void> {
	    return await this._set("autodelete_limit", newLimit);
	}
	async getChannelOptions(): Promise<{[key: string]: ChannelOptions}> {
	    return await this._getJson("channeloptions", {});
	}
	async setChannelOptions(newOpts: { [key: string]: ChannelOptions }): Promise<void> {
	    return await this._setJson("channeloptions", newOpts);
	}
	async getAutodelete(): Promise<AutodeleteField> {
	    return await this._getJson("autodelete", { rules: [], nextID: 1 });
	}
	async addAutodelete(rule: AutodeleteRuleNoID | AutodeleteRule): Promise<number> {
	    const autodelete = await this.getAutodelete();
	    if (!rule.id) rule.id = autodelete.nextID++;
	    autodelete.rules.push(rule as AutodeleteRule);
	    await this._setJson("autodelete", autodelete);
	    return rule.id;
	}
	/** Pause or resume a rule in one channel; false if the rule is gone or nothing changed. */
	async setAutodeletePaused(id: number, channel: Snowflake, paused: boolean): Promise<boolean> {
	    const autodelete = await this.getAutodelete();
	    const rule = autodelete.rules.find(r => r.id === id);
	    if (!rule) return false;
	    const current = rule.paused_channels ?? [];
	    if (current.includes(channel) === paused) return false;
	    const next = paused ? [...current, channel] : current.filter(c => c !== channel);
	    if (next.length > 0) rule.paused_channels = next;
	    else delete rule.paused_channels;
	    await this._setJson("autodelete", autodelete);
	    return true;
	}
	async removeAutodelete(id: number): Promise<boolean> {
	    const autodelete = await this.getAutodelete();
		const res = !!autodelete.rules.find(rule => rule.id === id);
	    autodelete.rules = autodelete.rules.filter(rule => rule.id !== id);
	    await this._setJson("autodelete", autodelete);
		return res;
	}
	async getQuickrank(): Promise<QuickrankField> {
	    const res = await this._getJson("quickrank", {
	        nameAlias: {},
	        timeAlias: [],
	        emojiAlias: {},
	        providesAlias: {},
	    });
	    if (!res.providesAlias) res.providesAlias = {};
	    // null-prototype: nameAlias is looked up by user text (`ip!rank name`)
	    res.nameAlias = nullProto(res.nameAlias);
	    res.emojiAlias = nullProto(res.emojiAlias);
	    res.providesAlias = nullProto(res.providesAlias);
	    return res;
	}
	async setQuickrank(nv: QuickrankField): Promise<void> {
	    return await this._setJson("quickrank", nv);
	}
	// BOOL, these could probably be condensed
	async getLogEnabled(): Promise<boolean> {
	    // cached
	    return await this._getBool("logging", /*default:*/ false);
	}
	async setLogEnabled(bool: boolean) : Promise<void>{
	    return await this._set("logging", bool.toString());
	}
	async ticketConfigured(): Promise<boolean> {
		const v = await this._get("ticket");
		return v != null;
	}
	async getTicket(): Promise<TicketConfig> {
	    return await this._getJson("ticket", {
	        main: {
	            dm_on_close: true, // defaults to true if tickets haven't been configured
	        },
	    });
	}
	async setTicket(nt: TicketConfig | undefined): Promise<void> {
	    return await this._setJson("ticket", nt);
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
	async setUnknownCommandMessages(bool: "always" | "admins" | "never"): Promise<void> {
	    if (bool === "always") {
	        return await this._set("unknownCommandMessages", "true");
	    }
	    if (bool === "admins") {
	        return await this._set("unknownCommandMessages", "admins");
	    }
	    if (bool === "never") {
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
	async setCommandErrors(bool: "always" | "admins" | "never"): Promise<void> {
	    if (bool === "always") {
	        return await this._set("failedPrecheckMessages", "true");
	    }
	    if (bool === "admins") {
	        return await this._set("failedPrecheckMessages", "false");
	    }
	    if (bool === "never") {
	        return await this._set("failedPrecheckMessages", "noone");
	    }
	}
	// async getPMOnFailure(): Promise<"always" | "admins" | "never"> {
	// 	const value = await this._get("pmonfailure");
	// 	if (value === "true") {
	// 		return "always";
	// 	}
	// 	if (value === "false") {
	// 		return "admins";
	// 	}
	// 	if (value === "noone") {
	// 		return "never";
	// 	}
	// 	return "never"; // default
	// }
	// async setPMOnFailure(bool: "always" | "admins" | "never") {
	// 	if (bool === "always") {
	// 		return await this._set("pmonfailure", "true");
	// 	}
	// 	if (bool === "admins") {
	// 		return await this._set("pmonfailure", "false");
	// 	}
	// 	if (bool === "never") {
	// 		return await this._set("pmonfailure", "noone");
	// 	}
	// }
	async getAutospaceChannels(): Promise<boolean> {
	    return await this._getBool("channel_spacing", false);
	}
	async setAutospaceChannels(bool: boolean): Promise<void> {
	    return await this._set("channel_spacing", bool.toString());
	}
	async getEvents(): Promise<Events> {
	    const events = await this._getJson("events", {
	        userJoin: undefined,
	        userLeave: undefined,
	    });
	    if (!events.userLeave) {
	        const goodbyeMessage = await this._get("goodbye");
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
	            events.userLeave = { action: "none" }; // to prevent future refetching after events is re-saved.
	        }
	    }
	    if (!events.userJoin) {
	        const welcomeMessage = await this._get("welcome");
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
	async setEvents(newEvents: Events): Promise<void> {
	    return await this._setJson("events", newEvents);
	}
	async getFunEnabled(): Promise<boolean> {
	    return await this._getBool("funEnabled", true);
	}
	async setFunEnabled(value: boolean): Promise<void> {
	    return await this._setBool("funEnabled", value);
	}
	// async getSpeedrun() {
	// 	return await this._getJson("speedrunv2");
	// }
	async getSpeedrunDefault(): Promise<{gameID: string, categoryID: string} | undefined> {
	    const [gameID, categoryID] = (
	        (await this._get("speedrun")) || ""
	    ).split(`, `);
	    if (!categoryID) {
	        return undefined;
	    } // category id will be undefined because [1] of .split will be undefined.
	    return { gameID: gameID, categoryID: categoryID };
	}
	async setSpeedrunDefault(gameID: string, categoryID: string): Promise<void> {
	    return await this._set("speedrun", `${gameID}, ${categoryID}`);
	}
	async disableSpeedrun(): Promise<void> {
	    return await this._set("speedrun", null as unknown as undefined);
	}
	async addError(error: string, settingCause: string): Promise<void> {
	    // log for the ip!error log
	    void error;
	    void settingCause;
	}
}

export default Database;

/*

	return{
get/setPrefix			prefix = guild.prefix;
get/setLists			allPastebin = tryParse(guild.searchablePastebins) || allPastebin;
replaced			if(guild.quotes) allPastebin.quote = guild.quotes;
			speedrun = guild.speedrun;
unused			disabledCommands = tryParse(guild.disabledCommands) || disabledCommands;
			rankmojis = tryParse(guild.rankmojis) || rankmojis;
			rankmojiChannel = guild.rankmojiChannel;
get/setAutoban			nameScreening = tryParse(guild.nameScreening) || nameScreening;
			permReplacements = tryParse(guild.permreplacements) || permReplacements;
get/setLogEnabled			logging = guild.logging === "true" ? true : false;
get/setUnknownCommandMessages			unknownCommandMessages = guild.unknownCommandMessages === "true" || !guild.unknownCommandMessages ? true : false;
get/setFailedPrecheckMessages			failedPrecheckMessages = guild.failedPrecheckMessages === "true" || !guild.failedPrecheckMessages ? true : false;
			channelSpacing = guild.channel_spacing === "true" ? true : false;
			events.welcome = guild.welcome || events.welcome;
			events.goodbye = guild.goodbye || events.goodbye;
	};

*/
