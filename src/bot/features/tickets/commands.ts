// The old `ticket …` setup commands (`ticket category`, `ticket welcome`, `createticketbtn`
// and the rest), replaced by the /ticket panel (panel.ts): typing one says where it went.
// Their slash forms are gone; /ticket is the panel. Also the check of a stored ticket text
// (the welcome message, the staff ping) that the panel uses.

import { unpingedRoles, type AllowedMentions } from "../../../lib/mentions";
import {
	hasMentionEveryone,
	setterMentions,
	type Command,
	type Ctx,
} from "../../framework";
import { moved } from "../channels/removed";

/**
 * A stored ticket text and what it may ping: @everyone and @here only if its setter has
 * Mention Everyone (otherwise they're taken out, with a warning), and the roles its setter
 * could ping (a warning names the others). Texts stored before this check keep pinging
 * what they mention.
 */
export function vetText(
	ctx: Ctx,
	text: string,
	what: string,
): { text: string; mentions: AllowedMentions | undefined; warnings: string[] } {
	const warnings: string[] = [];
	if (/@(everyone|here)/.test(text) && !hasMentionEveryone(ctx)) {
		warnings.push(
			"To include @everyone or @here in " +
				what +
				", you must have permission to MENTION_EVERYONE.",
		);
		text = text.replace(/@(everyone|here)/g, "$1");
	}
	if (!text) return { text, mentions: undefined, warnings };
	const mentions = setterMentions(ctx, text);
	const unpinged = unpingedRoles(text, mentions);
	if (unpinged.length)
		warnings.push(
			unpinged.map((id) => "<@&" + id + ">").join(", ") +
				(unpinged.length === 1 ? " isn't" : " aren't") +
				" mentionable and you don't have permission to MENTION_EVERYONE, so " +
				(unpinged.length === 1 ? "it" : "they") +
				" won't be pinged.",
		);
	return { text, mentions, warnings };
}

const NOW =
	"Tickets are set up in one place now: `/ticket` (or `ticket`) has every setting, posts the button members press, and opens a test ticket.";

export const movedCommands: Command[] = [
	"ticket category",
	"ticket invitation",
	"ticket welcome",
	"ticket transcripts",
	"ticket ping",
	"ticket autoclose",
	"ticket deletetime",
	"ticket creatorcanclose",
	"ticket dmonclose",
	"ticket disable",
	"ticket diagnose",
	"ticket info",
	"createticketbtn",
].map((name) => moved(name, NOW));

/** `ticket logs`: the old logs were discontinued before the panel; transcripts replace them. */
export const logsNotice: Command = moved(
	"ticket logs",
	"Ticket logs are discontinued (Discord now expires attachment links). Choose a transcripts channel in `/ticket` instead: it copies every message and attachment sent in a ticket.",
);
