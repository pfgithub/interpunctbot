// Ticket messages built from the stored settings: what each text may ping is decided when
// it's set (src/lib/allowed-mentions.ts), so these build a Text with exactly those pings.

import type { TicketConfig, TicketTextKind } from "./storage";
import {
	designLayout,
	designTexts,
	fillMember,
	memberValues,
	message,
	olderTextMentions,
	row,
	storedDesign,
	textBlock,
	textWithMentions,
	type Row,
	type View,
	type Text,
	type BackgroundCtx,
} from "../../framework";
import { withUsers, type AllowedMentions } from "../../../lib/allowed-mentions";

/**
 * What a ticket text stored without its mentions (alreadyOpen, claimed, and pings and
 * welcomes from before they were stored) may ping: the framework's olderTextMentions.
 */
type OlderMentions = (text: string) => AllowedMentions;

/** OlderMentions in the ctx's server. */
export const olderMentions =
	(ctx: Pick<BackgroundCtx, "guilds" | "guild">): OlderMentions =>
	(text) =>
		olderTextMentions(ctx, ctx.guild.id, text);

const DEFAULT_TEXTS: { [key in TicketTextKind]: string } = {
	alreadyOpen: "{Mention}, Your ticket is here.",
	claimed: "This ticket has been assigned to {Mention}.",
};

/** {Mention} mentions `user` and {Name} is their username (escaped; the mention without one). */
const fillIn = (template: string, user: { id: string; name?: string }) =>
	fillMember(template, memberValues(user));

/**
 * A ticket text (stored or the default) for `user`, with {Mention} and {Name} filled in.
 * It pings them if it has {Mention}, and what `older` allows of what the template mentions.
 */
export function ticketText(
	config: TicketConfig,
	kind: TicketTextKind,
	user: { id: string; name?: string },
	older: OlderMentions,
): { content: string; allowed: AllowedMentions } {
	const template = config.texts?.[kind] || DEFAULT_TEXTS[kind];
	return {
		content: fillIn(template, user),
		allowed: withUsers(
			older(template),
			template.includes("{Mention}") ? [user.id] : [],
		),
	};
}

/** under the welcome message when transcripts are on */
const LOGGED_NOTICE =
	"Messages sent in this channel will be logged and visible to moderators.";

/** What the first message adds around a plain welcome message, at most: the creator, the notice. */
export const WELCOME_ADDED =
	`<@${"0".repeat(20)}>, `.length + 2 + LOGGED_NOTICE.length;

/**
 * The first message in a new ticket: the creator, then the welcome message (or how to
 * set one) with {Mention} and {Name} filled in, then Close and Claim (`controls`) and the
 * rank menu. It pings the creator and what the welcome message's setter could ping (older
 * settings: what `older` allows). A fancy welcome message puts Close and Claim and the
 * rank menu where its blocks for them are (else at the end), and the creator's mention on
 * top unless it has {Mention}.
 */
export function welcomePost(
	config: TicketConfig,
	creator: { id: string; name?: string },
	parts: { controls: Row<never>; rank?: Row<never> },
	/** the ticket command, as replies name it (where to write a welcome message) */
	ticketCommand: Text,
	older: OlderMentions,
): View {
	const { welcome, welcomeMentions, welcomeDesign, transcripts } = config;
	const pings = withUsers(welcomeMentions ?? older(welcome ?? ""), [
		creator.id,
	]);
	const design = storedDesign(welcomeDesign);
	if (!design)
		return message(
			textWithMentions(
				`<@${creator.id}>, ` +
					(welcome
						? fillIn(welcome, creator)
						: `No welcome message has been set. Admins can write one in ${ticketCommand.markdown}.`) +
					(transcripts ? "\n\n" + LOGGED_NOTICE : ""),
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
			...(transcripts ? [textBlock(`-# ${LOGGED_NOTICE}`)] : []),
		],
	};
}

/** `text` as a Discord quote: "> " before each line. */
export const quoted = (text: string): string =>
	text
		.split("\n")
		.map((l) => "> " + l)
		.join("\n");

/** The staff roles' mentions, the staff ping's text. */
export const staffPingText = (roles: readonly string[]): string =>
	roles.map((id) => `<@&${id}>`).join(" ");

/**
 * The staff ping, sent when the creator first writes (or answers the question): the old
 * bot's ping text if it has one, else the staff roles' mentions; it pings what its setter
 * could ping, or what `older` allows when that wasn't stored. undefined if unset.
 */
export function staffPing(
	config: TicketConfig,
	older: OlderMentions,
): View | undefined {
	const ping = config.ping || staffPingText(config.staff ?? []);
	if (!ping) return undefined;
	return message(textWithMentions(ping, config.pingMentions ?? older(ping)));
}
