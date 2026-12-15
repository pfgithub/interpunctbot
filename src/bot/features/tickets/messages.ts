// Ticket texts the bot sends from stored settings: what each may ping is decided when it
// was set (src/lib/allowed-mentions.ts), so these build a Text with exactly those pings.

import type { TicketConfig, TicketMessageType } from "./storage";
import {
	designLayout,
	designTexts,
	escapeNoPings,
	message,
	row,
	storedDesign,
	textBlock,
	textWithMentions,
	type Row,
	type View,
} from "../../framework";
import {
	mentionsIn,
	withUsers,
	type AllowedMentions,
} from "../../../lib/allowed-mentions";

const DEFAULT_MESSAGES: { [key in TicketMessageType]: string } = {
	doublejoin: "{Mention}, Your ticket is here.",
	selfassign: "This ticket has been assigned to {Mention}.",
};

/** {Mention} mentions `user` and {Name} is their username (escaped; the mention without one). */
function fillIn(template: string, user: { id: string; name?: string }): string {
	const mention = `<@${user.id}>`;
	return template
		.split("{Mention}")
		.join(mention)
		.split("{Name}")
		.join(escapeNoPings(user.name || "") || mention);
}

/**
 * A ticket message (stored or the default) for `user`, with {Mention} and {Name} filled in.
 * It pings them if it has {Mention}, and whatever the stored template mentions.
 */
export function ticketMessage(
	config: TicketConfig,
	kind: TicketMessageType,
	user: { id: string; name?: string },
): { content: string; allowed: AllowedMentions } {
	const template = config.main.messages?.[kind] || DEFAULT_MESSAGES[kind];
	return {
		content: fillIn(template, user),
		allowed: mentionsIn(
			template,
			template.includes("{Mention}") ? [user.id] : [],
		),
	};
}

const TRANSCRIPTS =
	"Messages sent in this channel will be logged and visible to moderators.";

/**
 * The first message in a new ticket: the creator, then the welcome message (or how to
 * set one) with {Mention} and {Name} filled in, then Close and Claim (`controls`) and the
 * rank menu. It pings the creator and what the welcome message's setter could ping (older
 * settings: whatever it mentions). A fancy welcome message puts Close and Claim and the
 * rank menu where its blocks for them are (else at the end), and the creator's mention on
 * top unless it has {Mention}.
 */
export function welcomePost(
	config: TicketConfig,
	creator: { id: string; name?: string },
	parts: { controls: Row<never>; rank?: Row<never> },
): View {
	const { joinmsg, joinmsgMentions, joinmsgDesign, transcripts } =
		config.main;
	const pings = withUsers(joinmsgMentions ?? mentionsIn(joinmsg ?? ""), [
		creator.id,
	]);
	const design = storedDesign(joinmsgDesign);
	if (!design)
		return message(
			textWithMentions(
				`<@${creator.id}>, ` +
					(joinmsg
						? fillIn(joinmsg, creator)
						: "No welcome message has been set. Admins can write one in `/ticket`.") +
					(transcripts ? "\n\n" + TRANSCRIPTS : ""),
				pings,
			),
			[parts.controls, ...(parts.rank ? [parts.rank] : [])],
		);
	const mentioned = designTexts(design).some((t) => t.includes("{Mention}"));
	const body = designLayout(
		design,
		(t) => textWithMentions(fillIn(t, creator), pings),
		{
			ticket: [row(...parts.controls)],
			rank: parts.rank ? [row(...parts.rank)] : [],
		},
	).layout;
	return {
		layout: [
			...(mentioned
				? []
				: [textBlock(textWithMentions(`<@${creator.id}>`, pings))]),
			...body,
			...(transcripts ? [textBlock(`-# ${TRANSCRIPTS}`)] : []),
		],
	};
}
