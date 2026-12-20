// Ticket messages built from the stored settings: what each text may ping is decided when
// it's set (src/lib/allowed-mentions.ts), so these build a Text with exactly those pings.

import type { TicketConfig, TicketTextKind } from "./storage";
import {
	joinText,
	container,
	designLayout,
	designTexts,
	fillMember,
	fitToPost,
	MAX_CONTENT,
	layout,
	memberValues,
	mention,
	message,
	olderTextMentions,
	row,
	storedDesign,
	textBlock,
	textWithMentions,
	userMarkdown,
	type Catalog,
	type Row,
	type View,
	type BackgroundCtx,
	renderedPlain,
	treeText,
	type Text,
	unpostable,
} from "../../framework";
import { WELCOME_BLOCKS } from "./forms";
import { withUsers, type AllowedMentions } from "../../../lib/allowed-mentions";
import { markdownOf } from "../../framework";
import { plainOf } from "../../framework";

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

/** {Mention} mentions `user` and {Name} is their username (escaped; the mention without one). */
const fillIn = (template: string, user: { id: string; name?: string }) =>
	fillMember(template, memberValues(user));

/**
 * A ticket text (stored or the default) for `user`, with {Mention} and {Name} filled in.
 * It pings them if it has {Mention} (not for the claim notice: they pressed Claim
 * themselves), and what `older` allows of what the template mentions.
 */
export function ticketText(
	t: Catalog,
	config: TicketConfig,
	kind: TicketTextKind,
	user: { id: string; name?: string },
	older: OlderMentions,
): { content: Text; allowed: AllowedMentions } {
	const stored = config.texts?.[kind];
	const template = stored || t.tickets.messages[kind];
	return {
		// the server's markdown, as it is; the default keeps its tree
		// a stored text cut to fit if the member's name makes it too long
		content: stored
			? userMarkdown(fitToPost(fillIn(stored, user)))
			: treeText(
					renderedPlain(t.tickets.messages[kind], (x) =>
						fillIn(x, user),
					).node,
				),
		allowed: withUsers(
			older(plainOf(template)),
			kind !== "claimed" && plainOf(template).includes("{Mention}")
				? [user.id]
				: [],
		),
	};
}

/** The line a claimed ticket's first message gets. */
const claimedLine = (t: Catalog, claimer: string) =>
	t.tickets.messages.claimedBy(mention({ user: claimer, ping: false }));

/** What the first message adds around a plain welcome message, at most: the creator, the notices. */
export function welcomeAdded(t: Catalog): number {
	const longest = "0".repeat(20);
	return (
		markdownOf(
			t.tickets.messages.welcome(
				mention({ user: longest, ping: false }),
				joinText([], ""),
			),
		).length +
		2 +
		markdownOf(t.tickets.messages.copied).length +
		markdownOf(claimedLine(t, longest)).length
	);
}

/**
 * Why the stored welcome message can't be posted (a design code that doesn't read, or too
 * long with what the first message adds in `guildT`'s words), as sentences in `t`'s words;
 * undefined if it can.
 */
export function welcomeProblem(
	t: Catalog,
	config: TicketConfig,
	guildT: Catalog = t,
): Text | undefined {
	return unpostable(
		t,
		config.welcome ?? "",
		!!storedDesign(config.welcomeDesign),
		WELCOME_BLOCKS,
		welcomeAdded(guildT),
	);
}

/**
 * The first message in a new ticket, a card: the creator and the welcome message (or the
 * default) with {Mention} and {Name} filled in, a note when messages are copied to the
 * transcripts, who claimed it (`claimedBy`, once someone has), then Close and Claim
 * (`controls`) and the rank menu. It pings the creator and what the welcome message's
 * setter could ping (older settings: what `older` allows). A fancy welcome message puts
 * Close and Claim and the rank menu where its blocks for them are (else at the end), and
 * the creator's mention on top unless it has {Mention}. A welcome message that can't be
 * posted (welcomeProblem: the panel says why) gives way to the default one, so the ticket
 * still opens with a welcome.
 */
export function welcomePost(
	t: Catalog,
	config: TicketConfig,
	creator: { id: string; name?: string },
	parts: { controls: Row<never>; rank?: Row<never> },
	older: OlderMentions,
	claimedBy?: string,
): View {
	const usable = !welcomeProblem(t, config);
	const transcripts = config.transcripts ?? config.transcriptsForum;
	const welcome = usable ? config.welcome : undefined;
	const welcomeDesign = usable ? config.welcomeDesign : undefined;
	const pings = withUsers(
		(usable && config.welcomeMentions) || older(welcome ?? ""),
		[creator.id],
	);
	const notes = [
		...(transcripts ? [textBlock(t.tickets.messages.copied)] : []),
		...(claimedBy ? [textBlock(claimedLine(t, claimedBy))] : []),
	];
	const design = storedDesign(welcomeDesign);
	if (!design)
		return layout([
			container({}, [
				textBlock(
					textWithMentions(
						t.tickets.messages.welcome(
							mention({ user: creator.id, ping: false }),
							welcome
								? userMarkdown(
										fitToPost(
											fillIn(welcome, creator),
											MAX_CONTENT - welcomeAdded(t),
										),
									)
								: t.tickets.messages.defaultWelcome,
						),
						pings,
					),
				),
				...notes,
				row(...parts.controls),
				...(parts.rank ? [row(...parts.rank)] : []),
			]),
		]);
	const mentioned = designTexts(design).some((x) => x.includes("{Mention}"));
	const body = designLayout(
		design,
		(x) => textWithMentions(userMarkdown(fillIn(x, creator)), pings),
		{
			ticket: [row(...parts.controls)],
			rank: parts.rank ? [row(...parts.rank)] : [],
		},
	).layout;
	return {
		layout: [
			...(mentioned
				? []
				: [
						textBlock(
							textWithMentions(
								mention({ user: creator.id, ping: false }),
								pings,
							),
						),
					]),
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
	t: Catalog,
	config: TicketConfig,
	creator: string,
	older: OlderMentions,
): View | undefined {
	const staff = config.staff ?? [];
	const roles = staffPingText(staff);
	const ping = config.ping
		? userMarkdown(config.ping)
		: roles
			? t.tickets.messages.waiting(
					joinText(
						staff.map((id) => mention({ role: id, ping: false })),
						" ",
					),
					mention({ user: creator, ping: false }),
				)
			: undefined;
	if (!ping) return undefined;
	const allowed = config.pingMentions ?? older(config.ping || roles);
	return message(
		textWithMentions(ping, {
			...allowed,
			users: allowed.users.filter((u) => u !== creator),
		}),
	);
}
