// A rule in words: the sentence a delete rule reads as on the panel's page, and one line per
// rule for a list.

import type { AutodeleteRule, DeleteRule, MatchMessages } from "./storage";
import { durationFormat } from "../../../lib/duration-format";
import { code } from "../../framework";

/** Mentions of these ids, like `<#1>, <#2>` for `prefix` "#". */
export const mentionList = (ids: string[], prefix: "#" | "@" | "@&") =>
	ids.map((id) => `<${prefix}${id}>`).join(", ");

/** Text in inline code (a backtick in it can't end the code). */
/** User text in code style (the framework's code), as markdown. */
export const inlineCode = (s: string) => code(s).markdown;

/** Whose messages a rule deletes, or "" for anyone's. */
export const whoText = (r: Pick<DeleteRule, "users" | "roles">) =>
	[mentionList(r.users, "@"), mentionList(r.roles, "@&")]
		.filter((x) => x)
		.join(", ");

/** The longest a prefix is shown; a longer one is cut, with "…". */
const PREFIX_SHOWN = 40;

/**
 * Prefixes in code style joined with " or ": the first `max` of them, each cut to
 * PREFIX_SHOWN characters, then "and N more", so a long list can't take a page past
 * Discord's text limit.
 */
export function prefixList(prefixes: string[], max: number): string {
	// by code point, so an emoji isn't cut in half
	const cut = (p: string) => {
		const chars = [...p];
		return chars.length > PREFIX_SHOWN
			? chars.slice(0, PREFIX_SHOWN).join("") + "…"
			: p;
	};
	const shown = prefixes
		.slice(0, max)
		.map((p) => inlineCode(cut(p)))
		.join(" or ");
	const more = prefixes.length - max;
	return more > 0 ? `${shown} and ${more} more` : shown;
}

/** Which messages a rule deletes, in words (at most three of its prefixes). */
export function messagesText(m: MatchMessages): string {
	switch (m.type) {
		case "all":
			return "every message";
		case "chat":
			return "chat (messages without a link, a file or an embed)";
		case "prefix":
			return `messages starting with ${prefixList(m.prefixes, 3)}`;
	}
}

/** The parts of a delete rule the panel's page shows. */
type SentenceParts = Pick<
	DeleteRule,
	"channels" | "users" | "roles" | "messages" | "afterMs" | "keepRoles"
>;

/** A delete rule as a sentence: "Deletes every message in #a after 1 minute." */
export function ruleSentence(r: SentenceParts): string {
	const who = whoText(r);
	const where = r.channels.length
		? `in ${mentionList(r.channels, "#")}`
		: "in every channel";
	const keep = r.keepRoles.length
		? `, except from ${mentionList(r.keepRoles, "@&")}`
		: "";
	return `Deletes ${messagesText(r.messages)}${who ? ` from ${who}` : ""} ${where} after ${durationFormat(r.afterMs)}${keep}.`;
}

/** Any rule in one line. */
export function formatRule(rule: AutodeleteRule): string {
	switch (rule.type) {
		case "delete":
			return ruleSentence(rule);
		case "publish":
			return `Publishes every new message in <#${rule.channel}>.`;
		case "inert":
			return "Does nothing (a kind of rule inter·punct doesn't run).";
	}
}
