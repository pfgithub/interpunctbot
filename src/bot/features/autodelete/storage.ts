// Autodelete rules: one JSON list in the guild's settings row (the `autodelete` column), the
// one apply-rules.ts reads for every message, and the guild's rule limit (`autodelete_limit`).

import { GuildRow } from "../../../db/guild-row";
import {
	arrayOf,
	boolean,
	jsonSetting,
	literal,
	number,
	object,
	oneOf,
	orElse,
	snowflake,
	string,
	unknown,
	type Check,
	type Infer,
} from "../../../db/stored-json";
import type { SetupCount } from "../../../observability/db-stats";
import type { ChannelId } from "../../../lib/snowflake";

const channels = arrayOf(snowflake.channel);
const roles = arrayOf(snowflake.role);
const none = () => [];

/** The most prefixes a rule takes from the panel's form (a stored rule may have more). */
export const MAX_PREFIXES = 25;

/**
 * Which messages a delete rule deletes: every one, chat (a person's message without a link,
 * a file or an embed), or the ones starting with one of the prefixes.
 */
const MESSAGES = oneOf(
	object({ type: literal("all") }),
	object({ type: literal("chat") }),
	object({ type: literal("prefix"), prefixes: arrayOf(string) }),
);
export type MatchMessages = Infer<typeof MESSAGES>;

/**
 * The longest a delete rule waits: a year, as the duration argument reads "1 year" (365.2425
 * days). Longer has no use for clearing a channel, and a delete queued too far ahead
 * overflows the timed events' due time on Postgres.
 */
export const MAX_AFTER_MS = 31_556_952_000;

/**
 * A stored wait, at most MAX_AFTER_MS. A hand-edited rule may say more: it isn't read (the
 * rule is left out), since a shorter wait would delete its messages early.
 */
const afterMs: Check<number> = (v, path, problems) => {
	const ms = number(v, path, problems);
	if (ms === undefined || ms <= MAX_AFTER_MS) return ms;
	problems.push(`${path}: longer than the longest wait`);
	return undefined;
};

/** What a delete rule deletes and when; the autodelete panel's parts. */
export const DELETE_PARTS = {
	/**
	 * channels or categories; a thread is in its channel, unless exactChannels. Empty: every
	 * channel.
	 */
	channels,
	/**
	 * only messages sent right in `channels`: not in their threads, nor in the channels of a
	 * chosen category. On for the rules converted from the old commands, which deleted only
	 * there; off for a new rule. Unset reads as off: only code that always covered threads
	 * and categories writes a rule without it.
	 */
	exactChannels: orElse(boolean, () => false),
	/** these users' messages and those of members with these roles; both empty: anyone's */
	users: arrayOf(snowflake.user),
	roles,
	messages: MESSAGES,
	afterMs,
	/** members with one of these roles keep their messages */
	keepRoles: orElse(roles, none),
	/** if any, only the messages of members with one of these roles (the panel can't set it) */
	onlyRoles: orElse(roles, none),
	/** turned off in the panel: the rule is kept, and deletes nothing */
	disabled: orElse(boolean, () => false),
	/**
	 * channels where the rule is paused because the bot can't delete there (pause.ts); it
	 * resumes by itself on a match once the bot can again
	 */
	pausedIn: orElse(channels, none),
};

export const RULE = oneOf(
	object({ type: literal("delete"), id: number, ...DELETE_PARTS }),
	// publishes every new message in an announcement channel (/autopublish)
	object({
		type: literal("publish"),
		id: number,
		channel: snowflake.channel,
		disabled: orElse(boolean, () => false),
	}),
	// a rule that does nothing (an older bot's kind of rule), as it was stored: the panel
	// shows it so it can be deleted
	object({ type: literal("inert"), id: number, stored: unknown }),
);
/** a stored rule */
export type AutodeleteRule = Infer<typeof RULE>;
export type DeleteRule = Extract<AutodeleteRule, { type: "delete" }>;
/** a rule as made, before it's stored with an id */
export type NewRule =
	| Omit<DeleteRule, "id">
	| Omit<Extract<AutodeleteRule, { type: "publish" }>, "id">;

const setting = jsonSetting(
	"autodelete",
	object({ rules: arrayOf(RULE), nextId: number }),
	() => ({ rules: [], nextId: 1 }),
);

/** How many rules a server can have, unless an owner changed its limit. */
export const DEFAULT_RULE_LIMIT = 30;

/** The guild's limit on rules. */
export async function loadRuleLimit(guildId: string): Promise<number> {
	return (
		(await new GuildRow(guildId).load("autodelete_limit")) ||
		DEFAULT_RULE_LIMIT
	);
}

export async function saveRuleLimit(
	guildId: string,
	limit: number,
): Promise<void> {
	await new GuildRow(guildId).save("autodelete_limit", limit);
}

export async function loadRules(guildId: string): Promise<AutodeleteRule[]> {
	return (await setting.load(guildId)).rules;
}

/** The new rule's id, or the guild's limit if it has that many rules already. */
export async function addRule(
	guildId: string,
	rule: NewRule,
): Promise<{ id: number } | { limit: number }> {
	const limit = await loadRuleLimit(guildId);
	// checked in the same transaction as the write, so two adds at once can't pass the limit
	return await setting.update(guildId, (stored) => {
		if (stored.rules.length >= limit) return { limit };
		const id = stored.nextId++;
		stored.rules.push({ ...rule, id });
		return { id };
	});
}

/** The rule removed; undefined if there was no such rule. */
export async function removeRule(
	guildId: string,
	id: number,
): Promise<AutodeleteRule | undefined> {
	return await setting.update(guildId, (stored) => {
		const had = stored.rules.find((rule) => rule.id === id);
		stored.rules = stored.rules.filter((rule) => rule.id !== id);
		return had;
	});
}

/**
 * Puts a removed rule back with its id, in its place among the others (Undo); the guild's
 * limit if it has that many rules again, false if a rule has that id (it's back already).
 */
export async function restoreRule(
	guildId: string,
	rule: AutodeleteRule,
): Promise<true | false | { limit: number }> {
	const limit = await loadRuleLimit(guildId);
	return await setting.update(guildId, (stored) => {
		if (stored.rules.some((r) => r.id === rule.id)) return false;
		if (stored.rules.length >= limit) return { limit };
		const at = stored.rules.findIndex((r) => r.id > rule.id);
		if (at < 0) stored.rules.push(rule);
		else stored.rules.splice(at, 0, rule);
		return true;
	});
}

/** Replaces a rule (same id); false if there is no such rule. */
export async function replaceRule(
	guildId: string,
	rule: AutodeleteRule,
): Promise<boolean> {
	return await setting.update(guildId, (stored) => {
		const i = stored.rules.findIndex((r) => r.id === rule.id);
		if (i < 0) return false;
		stored.rules[i] = rule;
		return true;
	});
}

/** Turns a rule off (it's kept, and does nothing) or on again; false if there is no such rule. */
export async function saveRuleDisabled(
	guildId: string,
	id: number,
	disabled: boolean,
): Promise<boolean> {
	return await setting.update(guildId, (stored) => {
		const rule = stored.rules.find((r) => r.id === id);
		if (!rule || rule.type === "inert") return false;
		rule.disabled = disabled;
		return true;
	});
}

/** Pause or resume a delete rule in one channel; false if the rule is gone or nothing changed. */
export async function saveRulePaused(
	guildId: string,
	id: number,
	channel: ChannelId,
	paused: boolean,
): Promise<boolean> {
	return await setting.update(guildId, (stored) => {
		const rule = stored.rules.find((r) => r.id === id);
		if (rule?.type !== "delete") return false;
		if (rule.pausedIn.includes(channel) === paused) return false;
		rule.pausedIn = paused
			? [...rule.pausedIn, channel]
			: rule.pausedIn.filter((c) => c !== channel);
		return true;
	});
}

/** For the product stats: a server with rules, and each rule's kind (a delete rule's is what it deletes). */
export const autodeleteSetup: SetupCount = {
	column: "autodelete",
	features: ["autodelete"],
	count(stored, guildId) {
		const { rules } = setting.read(stored, guildId);
		return {
			features: rules.length ? ["autodelete"] : [],
			autodeleteRules: rules.map((r) =>
				r.type === "delete" ? r.messages.type : r.type,
			),
		};
	},
};
