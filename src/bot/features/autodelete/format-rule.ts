// A rule in words: the sentence a delete rule reads as on the panel's page, and one line per
// rule for a list.

import type { AutodeleteRule, DeleteRule, MatchMessages } from "./storage";
import {
	channelMention,
	code,
	mention,
	type Catalog,
	type Text,
} from "../../framework";

/** Mentions of these channels, like `<#1>, <#2>`; undefined for none. */
export const channelList = (t: Catalog, ids: readonly string[]) =>
	ids.length
		? t.autodelete.rule.mentions(ids.map(channelMention))
		: undefined;

/** Mentions of these roles; undefined for none. */
export const roleList = (t: Catalog, ids: readonly string[]) =>
	ids.length
		? t.autodelete.rule.mentions(
				ids.map((role) => mention({ role, ping: false })),
			)
		: undefined;

/** Whose messages a rule deletes: its users, then its roles; undefined for anyone's. */
export const whoText = (
	t: Catalog,
	r: Pick<DeleteRule, "users" | "roles">,
): Text | undefined => {
	const mentions = [
		...r.users.map((user) => mention({ user, ping: false })),
		...r.roles.map((role) => mention({ role, ping: false })),
	];
	return mentions.length ? t.autodelete.rule.mentions(mentions) : undefined;
};

/** The longest a prefix is shown; a longer one is cut, with "…". */
const PREFIX_SHOWN = 40;

/**
 * Prefixes in code style joined with " or ": the first `max` of them, each cut to
 * PREFIX_SHOWN characters, then "and N more", so a long list can't take a page past
 * Discord's text limit.
 */
export function prefixList(t: Catalog, prefixes: string[], max: number): Text {
	// by code point, so an emoji isn't cut in half
	const cut = (p: string) => {
		const chars = [...p];
		return chars.length > PREFIX_SHOWN
			? chars.slice(0, PREFIX_SHOWN).join("") + "…"
			: p;
	};
	return t.autodelete.rule.prefixes(
		prefixes.slice(0, max).map((p) => code(cut(p))),
		prefixes.length - max,
	);
}

/**
 * Which messages a rule deletes, in words (at most three of its prefixes); `first`: as the
 * start of a line.
 */
export function messagesText(
	t: Catalog,
	m: MatchMessages,
	first = false,
): Text {
	const which = first
		? t.autodelete.rule.whichFirst
		: t.autodelete.rule.which;
	switch (m.type) {
		case "all":
			return which.all;
		case "chat":
			return which.chat;
		case "prefix":
			return which.prefix(prefixList(t, m.prefixes, 3));
	}
}

/** The parts of a delete rule the panel's page shows. */
type SentenceParts = Pick<
	DeleteRule,
	"channels" | "users" | "roles" | "messages" | "afterMs" | "keepRoles"
>;

/**
 * A delete rule as a sentence: "Deletes every message in #a after 1 minute."; `off`: the
 * sentence of a rule that's turned off.
 */
export function ruleSentence(t: Catalog, r: SentenceParts, off = false): Text {
	const parts = {
		which: messagesText(t, r.messages),
		who: whoText(t, r),
		channels: channelList(t, r.channels),
		after: t.framework.format.duration(r.afterMs),
		keep: roleList(t, r.keepRoles),
	};
	return off
		? t.autodelete.rule.offSentence(parts)
		: t.autodelete.rule.sentence(parts);
}

/** Any rule in one line. */
export function formatRule(t: Catalog, rule: AutodeleteRule): Text {
	switch (rule.type) {
		case "delete":
			return ruleSentence(t, rule);
		case "publish":
			return t.autodelete.rule.publishes(channelMention(rule.channel));
		case "inert":
			return t.autodelete.rule.inert;
	}
}
