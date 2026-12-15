// Autodelete rules: one JSON list in the guild's settings row (the `autodelete` column), the
// one the handler that deletes messages (handler.ts) reads too, and the guild's rule limit
// (`autodelete_limit`).

import GuildRow, { type NotPromise } from "../../../db/guild-row";
import {
	arrayOf,
	boolean,
	literal,
	number,
	object,
	oneOf,
	readStored,
	string,
	type Check,
} from "../../../db/stored-json";

type AutodeleteInfo = {
	prefix: { prefix: string };
	user: { user: string };
	channel: { channel: string };
	role: { role: string };
	counting: { channel: string };
	textonly: { channel: string };
	/**
	 * A rule from the autodelete panel's parts: where, whose and which messages. The other
	 * kinds are the old commands' (the panel changes one into this when it's edited).
	 */
	match: {
		/** channels and categories; empty: every channel */
		channels: string[];
		/** whose messages: these users and members with these roles; both empty: anyone's */
		users: string[];
		roles: string[];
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
		exclude: string[];
		include_only: string[];
	};
	/**
	 * user, role and prefix rules: the channels the rule deletes in (none or empty: every
	 * channel). Channel rules have their one channel.
	 */
	only_channels?: string[];
	/**
	 * Channels where the rule is paused because the bot lacks Manage Messages there
	 * (src/bot/features/autodelete/pause.ts). It resumes by itself on a match once the bot has it again.
	 */
	paused_channels?: string[];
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

type AutodeleteField = {
	rules: AutodeleteRule[];
	nextID: number;
};

const ids = arrayOf(string);
/** what every kind of rule has */
const COMMON = {
	duration: oneOf(
		number,
		object({ type: literal("autoreact"), reactions: arrayOf(string) }),
		object({ type: literal("autopublish") }),
	),
	id: number,
};
const OPTIONAL = {
	apply_roles: object({ exclude: ids, include_only: ids }),
	only_channels: ids,
	paused_channels: ids,
	disabled: boolean,
};
const ruleOf = <K extends string, F extends Record<string, Check<unknown>>>(
	type: K,
	fields: F,
) => object({ type: literal(type), ...COMMON, ...fields }, OPTIONAL);
const RULE = oneOf(
	ruleOf("prefix", { prefix: string }),
	ruleOf("user", { user: string }),
	ruleOf("channel", { channel: string }),
	ruleOf("role", { role: string }),
	ruleOf("counting", { channel: string }),
	ruleOf("textonly", { channel: string }),
	ruleOf("match", {
		channels: ids,
		users: ids,
		roles: ids,
		messages: oneOf(
			object({ type: literal("all") }),
			object({ type: literal("textonly") }),
			object({ type: literal("prefix"), prefixes: ids }),
		),
	}),
) as Check<AutodeleteRule>;
const CHECK: Check<AutodeleteField> = object({
	rules: arrayOf(RULE),
	nextID: number,
});

const fieldFrom = (stored: unknown, guildId: string): AutodeleteField =>
	readStored(
		stored,
		CHECK,
		{ rules: [], nextID: 1 },
		"guilds.autodelete",
		guildId,
	);

/** updateJson for the rules. */
function updateRules<R>(
	row: GuildRow,
	change: (field: AutodeleteField) => NotPromise<R>,
): Promise<R> {
	return row.updateJson(
		"autodelete",
		(stored) => fieldFrom(stored, row.guild),
		change,
	);
}

/** The guild's limit on rules (30 unless an owner changed it). */
export async function ruleLimit(guildId: string): Promise<number> {
	return (await new GuildRow(guildId).get("autodelete_limit")) || 30;
}

export async function setRuleLimit(
	guildId: string,
	limit: number,
): Promise<void> {
	await new GuildRow(guildId).set("autodelete_limit", limit);
}

export async function listRules(guildId: string): Promise<AutodeleteRule[]> {
	return fieldFrom(await new GuildRow(guildId).get("autodelete"), guildId)
		.rules;
}

/** The new rule's id, or the guild's limit if it has that many rules already. */
export async function addRule(
	guildId: string,
	rule: AutodeleteRuleNoID,
): Promise<{ id: number } | { limit: number }> {
	const row = new GuildRow(guildId);
	const limit = (await row.get("autodelete_limit")) || 30;
	// checked in the same transaction as the write, so two adds at once can't pass the limit
	return await updateRules(row, (field) => {
		if (field.rules.length >= limit) return { limit };
		const id = field.nextID++;
		field.rules.push({ ...rule, id });
		return { id };
	});
}

/** false if there was no such rule */
export async function removeRule(
	guildId: string,
	id: number,
): Promise<boolean> {
	return await updateRules(new GuildRow(guildId), (field) => {
		const had = field.rules.some((rule) => rule.id === id);
		field.rules = field.rules.filter((rule) => rule.id !== id);
		return had;
	});
}

/** Adds as many of `rules` as the limit allows: how many were added, and the limit. */
export async function addRules(
	guildId: string,
	rules: AutodeleteRuleNoID[],
): Promise<{ added: number; limit: number }> {
	const row = new GuildRow(guildId);
	const limit = (await row.get("autodelete_limit")) || 30;
	return await updateRules(row, (field) => {
		let added = 0;
		for (const rule of rules) {
			if (field.rules.length >= limit) break;
			field.rules.push({ ...rule, id: field.nextID++ });
			added++;
		}
		return { added, limit };
	});
}

/** Replaces a rule (same id); false if there is no such rule. */
export async function replaceRule(
	guildId: string,
	rule: AutodeleteRule,
): Promise<boolean> {
	return await updateRules(new GuildRow(guildId), (field) => {
		const i = field.rules.findIndex((r) => r.id === rule.id);
		if (i < 0) return false;
		field.rules[i] = rule;
		return true;
	});
}

/** Turns a rule off (it's kept, and deletes nothing) or on again; false if there is no such rule. */
export async function setRuleDisabled(
	guildId: string,
	id: number,
	disabled: boolean,
): Promise<boolean> {
	return await updateRules(new GuildRow(guildId), (field) => {
		const rule = field.rules.find((r) => r.id === id);
		if (!rule) return false;
		if (disabled) rule.disabled = true;
		else delete rule.disabled;
		return true;
	});
}

/** Pause or resume a rule in one channel; false if the rule is gone or nothing changed. */
export async function setRulePaused(
	guildId: string,
	id: number,
	channel: string,
	paused: boolean,
): Promise<boolean> {
	return await updateRules(new GuildRow(guildId), (field) => {
		const rule = field.rules.find((r) => r.id === id);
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
