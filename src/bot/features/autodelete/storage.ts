// Autodelete rules: one JSON list in the guild's settings row (the `autodelete` column), the
// one the handler that deletes messages (apply-rules.ts) reads too, and the guild's rule limit
// (`autodelete_limit`).

import GuildRow, { type NotPromise } from "../../../db/guild-row";
import {
	arrayOf,
	boolean,
	jsonSetting,
	literal,
	number,
	object,
	oneOf,
	string,
	type Check,
	type Infer,
} from "../../../db/stored-json";

const ids = arrayOf(string);

const DURATION = oneOf(
	// ms after the message
	number,
	// reacting instead of deleting
	object({ type: literal("autoreact"), reactions: ids }),
	// publishing (an announcement channel) instead of deleting
	object({ type: literal("autopublish") }),
);
export type AutodeleteDuration = Infer<typeof DURATION>;

/**
 * Which messages a match rule deletes: every one, chat (no link, file or embed), or the
 * ones starting with one of the prefixes.
 */
const MATCH_MESSAGES = oneOf(
	object({ type: literal("all") }),
	object({ type: literal("textonly") }),
	object({ type: literal("prefix"), prefixes: ids }),
);
export type MatchMessages = Infer<typeof MATCH_MESSAGES>;

/** what every kind of rule has besides its kind's fields */
const OPTIONAL = {
	apply_roles: object({ exclude: ids, include_only: ids }),
	/**
	 * user, role and prefix rules: the channels the rule deletes in (none or empty: every
	 * channel). Channel rules have their one channel.
	 */
	only_channels: ids,
	/**
	 * channels where the rule is paused because the bot lacks Manage Messages there
	 * (pause.ts); it resumes by itself on a match once the bot has it again
	 */
	paused_channels: ids,
	/** turned off in the autodelete panel: the rule is kept, and deletes nothing */
	disabled: boolean,
	/** stored rules have one; a rule about to be added doesn't yet */
	id: number,
};
const ruleOf = <K extends string, F extends Record<string, Check<unknown>>>(
	type: K,
	fields: F,
) => object({ type: literal(type), duration: DURATION, ...fields }, OPTIONAL);
const RULE = oneOf(
	ruleOf("prefix", { prefix: string }),
	ruleOf("user", { user: string }),
	ruleOf("channel", { channel: string }),
	ruleOf("role", { role: string }),
	ruleOf("counting", { channel: string }),
	ruleOf("textonly", { channel: string }),
	// a rule from the autodelete panel's parts: where (channels and categories; empty:
	// every channel), whose (these users and members with these roles; both empty:
	// anyone's) and which messages. The other kinds are the old commands' (the panel
	// changes one into this when it's edited).
	ruleOf("match", {
		channels: ids,
		users: ids,
		roles: ids,
		messages: MATCH_MESSAGES,
	}),
);
/** a rule as made, before it's stored with an id */
export type AutodeleteRuleNoID = Infer<typeof RULE>;
/** a stored rule */
export type AutodeleteRule = AutodeleteRuleNoID & { id: number };

const STORED = object({
	rules: arrayOf(
		// stored rules all have an id
		((v, path, problems) => {
			const rule = RULE(v, path, problems);
			if (rule?.id !== undefined) return rule as AutodeleteRule;
			if (rule) problems.push(`${path}.id: missing`);
			return undefined;
		}) satisfies Check<AutodeleteRule>,
	),
	nextID: number,
});

const setting = jsonSetting("autodelete", STORED, () => ({
	rules: [],
	nextID: 1,
}));

/** updateJson for the rules. */
const updateRules = <R>(
	guildId: string,
	change: (field: Infer<typeof STORED>) => NotPromise<R>,
): Promise<R> => setting.update(guildId, change);

/** How many rules a server can have, unless an owner changed its limit. */
export const DEFAULT_RULE_LIMIT = 30;

/** The guild's limit on rules. */
export async function loadRuleLimit(guildId: string): Promise<number> {
	return (
		(await new GuildRow(guildId).get("autodelete_limit")) ||
		DEFAULT_RULE_LIMIT
	);
}

export async function saveRuleLimit(
	guildId: string,
	limit: number,
): Promise<void> {
	await new GuildRow(guildId).set("autodelete_limit", limit);
}

export async function loadRules(guildId: string): Promise<AutodeleteRule[]> {
	return (await setting.load(guildId)).rules;
}

/** The new rule's id, or the guild's limit if it has that many rules already. */
export async function addRule(
	guildId: string,
	rule: AutodeleteRuleNoID,
): Promise<{ id: number } | { limit: number }> {
	const limit = await loadRuleLimit(guildId);
	// checked in the same transaction as the write, so two adds at once can't pass the limit
	return await updateRules(guildId, (field) => {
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
	return await updateRules(guildId, (field) => {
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
	const limit = await loadRuleLimit(guildId);
	return await updateRules(guildId, (field) => {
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
	return await updateRules(guildId, (field) => {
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
	return await updateRules(guildId, (field) => {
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
	return await updateRules(guildId, (field) => {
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
