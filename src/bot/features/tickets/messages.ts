// Ticket messages built from the stored settings: what each text may ping is decided when
// it's set (src/lib/allowed-mentions.ts), so these build a Text with exactly those pings.

import type { TicketConfig, TicketTextKind } from "./storage";
import {
	container,
	designLayout,
	designTexts,
	fillMember,
	layout,
	memberValues,
	message,
	olderTextMentions,
	raw,
	row,
	storedDesign,
	textBlock,
	textWithMentions,
	type Row,
	type View,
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
	claimed: "📝 {Mention} is taking care of this ticket.",
};

/** A ticket's first message when the server hasn't written a welcome message. */
export const DEFAULT_WELCOME =
	"Thanks for opening a ticket. Write what you need here, and the staff will answer.";

/** {Mention} mentions `user` and {Name} is their username (escaped; the mention without one). */
const fillIn = (template: string, user: { id: string; name?: string }) =>
	fillMember(template, memberValues(user));

/**
 * A ticket text (stored or the default) for `user`, with {Mention} and {Name} filled in.
 * It pings them if it has {Mention} (not for the claim notice: they pressed Claim
 * themselves), and what `older` allows of what the template mentions.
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
			kind !== "claimed" && template.includes("{Mention}")
				? [user.id]
				: [],
		),
	};
}

/** under the welcome message when transcripts are on */
const COPIED_NOTICE =
	"-# A copy of each message here goes to the staff's transcripts.";

/** The line a claimed ticket's first message gets. */
const claimedLine = (claimer: string) => `-# 📝 Claimed by <@${claimer}>.`;

/** What the first message adds around a plain welcome message, at most: the creator, the notices. */
export const WELCOME_ADDED =
	`<@${"0".repeat(20)}>, `.length +
	2 +
	COPIED_NOTICE.length +
	claimedLine("0".repeat(20)).length;

/**
 * The first message in a new ticket, a card: the creator and the welcome message (or the
 * default) with {Mention} and {Name} filled in, a note when messages are copied to the
 * transcripts, who claimed it (`claimedBy`, once someone has), then Close and Claim
 * (`controls`) and the rank menu. It pings the creator and what the welcome message's
 * setter could ping (older settings: what `older` allows). A fancy welcome message puts
 * Close and Claim and the rank menu where its blocks for them are (else at the end), and
 * the creator's mention on top unless it has {Mention}.
 */
export function welcomePost(
	config: TicketConfig,
	creator: { id: string; name?: string },
	parts: { controls: Row<never>; rank?: Row<never> },
	older: OlderMentions,
	claimedBy?: string,
): View {
	const { welcome, welcomeMentions, welcomeDesign, transcripts } = config;
	const pings = withUsers(welcomeMentions ?? older(welcome ?? ""), [
		creator.id,
	]);
	const notes = [
		...(transcripts ? [textBlock(raw(COPIED_NOTICE))] : []),
		...(claimedBy ? [textBlock(raw(claimedLine(claimedBy)))] : []),
	];
	const design = storedDesign(welcomeDesign);
	if (!design)
		return layout([
			container({}, [
				textBlock(
					textWithMentions(
						`<@${creator.id}>, ` +
							(welcome
								? fillIn(welcome, creator)
								: DEFAULT_WELCOME),
						pings,
					),
				),
				...notes,
				row(...parts.controls),
				...(parts.rank ? [row(...parts.rank)] : []),
			]),
		]);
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
			...notes,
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
 * The staff ping, sent when the creator first writes (or answers the question): the staff
 * roles' mentions and who is waiting, or the old bot's ping text if it has one; it pings
 * what its setter could ping (never the creator), or what `older` allows when that wasn't
 * stored. undefined if unset.
 */
export function staffPing(
	config: TicketConfig,
	creator: string,
	older: OlderMentions,
): View | undefined {
	const roles = staffPingText(config.staff ?? []);
	const ping =
		config.ping ||
		(roles && `${roles}, <@${creator}> is waiting for an answer here.`);
	if (!ping) return undefined;
	const allowed = config.pingMentions ?? older(config.ping || roles);
	return message(
		textWithMentions(ping, {
			...allowed,
			users: allowed.users.filter((u) => u !== creator),
		}),
	);
}
