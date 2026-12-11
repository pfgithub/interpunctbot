// Ticket texts the bot sends from stored settings: what each may ping is decided when it
// was set (src/mentions.ts), so these build a Text with exactly those pings.

import type { TicketConfig, TicketMessageType } from "../../../Database";
import { escapeLikeOldRouter, Text } from "../../framework";
import { mentionsIn, withUsers, type AllowedMentions } from "../../../mentions";

/** `content` that pings exactly what `allowed` lists. */
export function storedText(content: string, allowed: AllowedMentions): Text {
	return new Text(content, {
		users: allowed.users,
		roles: allowed.roles,
		everyone: allowed.parse.includes("everyone"),
	});
}

const DEFAULT_MESSAGES: { [key in TicketMessageType]: string } = {
	doublejoin: "{Mention}, Your ticket is here.",
	selfassign: "This ticket has been assigned to {Mention}.",
};

/**
 * A ticket message (stored or the default) for `user`: {Mention} mentions them and
 * {Name} is their username. It pings them if it has {Mention}, and whatever the stored
 * template mentions.
 */
export function ticketMessage(
	config: TicketConfig,
	kind: TicketMessageType,
	user: { id: string; name?: string },
): { content: string; allowed: AllowedMentions } {
	const template = config.main.messages?.[kind] || DEFAULT_MESSAGES[kind];
	const mention = `<@${user.id}>`;
	return {
		content: template
			.split("{Mention}")
			.join(mention)
			.split("{Name}")
			.join(escapeLikeOldRouter(user.name || "") || mention),
		allowed: mentionsIn(
			template,
			template.includes("{Mention}") ? [user.id] : [],
		),
	};
}

/**
 * The first message in a new ticket: the creator, then the welcome message (or how to
 * set one). It pings the creator and what the welcome message's setter could ping
 * (older settings: whatever it mentions).
 */
export function welcomeMessage(config: TicketConfig, creatorId: string): Text {
	const { joinmsg, joinmsgMentions, transcripts } = config.main;
	return storedText(
		`<@${creatorId}>, ` +
			(joinmsg ||
				"No join message has been set. Set one with `ticket welcome <Welcome message…>`") +
			(transcripts
				? "\n\nMessages sent in this channel will be logged and visible to moderators."
				: ""),
		withUsers(joinmsgMentions ?? mentionsIn(joinmsg ?? ""), [creatorId]),
	);
}
