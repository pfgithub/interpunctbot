// Ticket messages built from the stored settings: what each text may ping is decided when
// it's set (src/lib/allowed-mentions.ts), so these build a Text with exactly those pings.

import type { TicketConfig, TicketTextKind } from "./storage";
import {
	ACCENT,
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
	section,
	slotOf,
	storedDesign,
	textBlock,
	thumbnail,
	postedDesign,
	postedRows,
	type Part,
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

/** What the first message shows besides the settings: who claimed it, the member's avatar and answer. */
export type FirstPostExtras = {
	/** who claimed the ticket, once someone has */
	claimedBy?: string;
	/** the member's avatar, beside the welcome message */
	avatar?: string;
	/** the member's answer to the question, under the welcome message */
	answer?: string;
};

/** The member's answer to the question in the first message, in `t`'s words. */
function answerText(t: Catalog, config: TicketConfig, answer: string): Text {
	return t.tickets.messages.answer(
		config.question === undefined
			? t.tickets.create.theirAnswer
			: userMarkdown(config.question),
		// the member's own markdown, quoted
		userMarkdown(quoted(answer)),
	);
}

/**
 * The first message in a new ticket, a card with a green accent (grey once closed, see
 * changedFirstPost): the creator's mention on its own line and the welcome message (or the
 * default) with {Mention} and {Name} filled in, beside the creator's avatar, their answer to
 * the question, a note when messages are copied to the transcripts, who claimed it (once
 * someone has), then Close and Claim (`controls`) and the rank menu. It pings the creator
 * and what the welcome message's setter could ping (older settings: what `older` allows).
 * A fancy welcome message puts the answer, Close and Claim and the rank menu where its
 * blocks for them are (else at the end), and the creator's mention on top unless it has
 * {Mention}. A welcome message that can't be posted (welcomeProblem: the panel says why)
 * gives way to the default one, so the ticket still opens with a welcome. Who claimed it is
 * always the text right above Close and Claim, where changedFirstPost finds it.
 */
export function welcomePost(
	t: Catalog,
	config: TicketConfig,
	creator: { id: string; name?: string },
	parts: { controls: Row<never>; rank?: Row<never> },
	older: OlderMentions,
	extras: FirstPostExtras = {},
): View {
	const usable = !welcomeProblem(t, config);
	const transcripts = config.transcripts ?? config.transcriptsForum;
	const welcome = usable ? config.welcome : undefined;
	const welcomeDesign = usable ? config.welcomeDesign : undefined;
	const pings = withUsers(
		(usable && config.welcomeMentions) || older(welcome ?? ""),
		[creator.id],
	);
	const answer =
		extras.answer === undefined
			? []
			: [textBlock(answerText(t, config, extras.answer))];
	const copied = transcripts ? [textBlock(t.tickets.messages.copied)] : [];
	const controls = [
		...(extras.claimedBy
			? [textBlock(claimedLine(t, extras.claimedBy))]
			: []),
		row(...parts.controls),
	];
	const design = storedDesign(welcomeDesign);
	if (!design) {
		const text = textWithMentions(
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
		);
		return layout([
			container({ accent: ACCENT.on }, [
				extras.avatar
					? section(
							text,
							thumbnail(extras.avatar, {
								description: t.tickets.messages.avatar,
							}),
						)
					: textBlock(text),
				...answer,
				...copied,
				...controls,
				...(parts.rank ? [row(...parts.rank)] : []),
			]),
		]);
	}
	const mentioned = designTexts(design).some((x) => x.includes("{Mention}"));
	const body = designLayout(
		design,
		(x) => textWithMentions(userMarkdown(fillIn(x, creator)), pings),
		{
			answer,
			ticket: controls,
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
			...copied,
		],
	};
}

/** How the first message changes: closed (with its line), reopened, or claimed by someone. */
export type FirstPostChange =
	| { t: "closed"; line: Text }
	| { t: "reopened" }
	| { t: "claimed"; line: Text };

/**
 * The ticket's first message as posted (`posted`), changed: its accent grey once closed
 * and green again once reopened (when the accent is the bot's), the closed line or who
 * claimed it right above Close and Claim, and those buttons drawn again (`controls`, which
 * says which of the posted message's rows they are). Everything else stays as posted: the
 * welcome message, the avatar, the answer, the rank menu. undefined when the message isn't
 * one the bot can read back.
 */
export function changedFirstPost(
	t: Catalog,
	posted: { content: string; rows?: unknown[]; layout?: unknown[] },
	controls: {
		row: Row<never>;
		/** which of the posted message's own rows (postedRows) Close and Claim are */
		at: number;
		/** the text right above them goes (the closed line, or an older claim) */
		replaceAbove: boolean;
	},
	change: FirstPostChange,
): View | undefined {
	const design = postedDesign(t, posted);
	if (!Array.isArray(design)) return undefined;
	const rows = postedRows(posted);
	if (!rows[controls.at]) return undefined;
	rows[controls.at] = row(...controls.row);
	// the boxes copied, so their parts can change
	const top: Part[] = design.map((p) =>
		p.type === 17 ? { ...p, components: [...p.components] } : p,
	);
	// the block where Close and Claim are (postedDesign's row blocks, in the rows' order):
	// the parts it's among, its place there, and its box
	const where = rowBlock(top, controls.at);
	if (!where) return undefined;
	const { list, box } = where;
	let i = where.i;
	if (controls.replaceAbove && list[i - 1]?.type === 10) list.splice(--i, 1);
	if (change.t !== "reopened")
		list.splice(i, 0, { type: 10, content: markdownOf(change.line) });
	// a colour of the bot's (not one a fancy welcome message chose) follows the state
	if (
		box &&
		change.t !== "claimed" &&
		(box.accent_color === ACCENT.on || box.accent_color === ACCENT.off)
	)
		box.accent_color = change.t === "closed" ? ACCENT.off : ACCENT.on;
	return designLayout(top, (md) => userMarkdown(md), { row: rows });
}

type Box = Extract<Part, { type: 17 }>;

/** The `at`th of the design's row blocks (from 0): the parts it's among, its place there, and its box. */
function rowBlock(
	top: Part[],
	at: number,
): { list: Part[]; i: number; box?: Box } | undefined {
	let n = -1;
	for (const [i, p] of top.entries()) {
		if (p.type !== 17) {
			if (slotOf(p) === "row" && ++n === at) return { list: top, i };
			continue;
		}
		for (const [j, c] of p.components.entries())
			if (slotOf(c) === "row" && ++n === at)
				return { list: p.components, i: j, box: p };
	}
	return undefined;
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
