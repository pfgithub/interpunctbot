// Give a rank from the member's message. A moderator right-clicks (or long-presses) the
// message a member posted, like a speedrun submission, and picks Apps → interpunct. The
// menu that opens has a button per rank they may give, each with its emoji: one tap gives
// it (the ranks it also gives come with it). When the server has more ranks than fit, or
// timed ranks, the menu also has Give a rank: a private panel with every rank and "Type
// their time", a box for the member's time. The announcement is a reply to that message,
// so the channel sees which run got which rank; the panel then shows an Undo, which takes
// the roles back and says so on the announcement.
//
// Taps on a phone: hold the message, Apps, interpunct, the rank (4). Reacting with a
// rank's emoji (reactions.ts) is the quickest way: hold, the emoji, ✅ (3).

import { highestFirst } from "../../../lib/role-order";
import { optional } from "../../../lib/optional";
import { RESTJSONErrorCodes } from "discord-api-types/v10";
import { discordErrorCode } from "../../../lib/discord-errors";
import { auditReason, firstLine, humanList } from "../../../lib/text";
import { logger } from "../../../observability/log";
import {
	button,
	callOf,
	code,
	container,
	type Ctx,
	durationFromText,
	element,
	fail,
	type FetchedMessage,
	type GuildCtx,
	inServer,
	type InServer,
	labelled,
	layout,
	MAX_CHOICES,
	MAX_SELECT_OPTIONS,
	messageAction,
	modal,
	raw,
	refusedForPermission,
	reply,
	type Response,
	row,
	select,
	Text,
	textBlock,
	textInput,
	warning,
} from "../../framework";
import { loadEmoji } from "./emojis";
import { customEmojiMarkup } from "../../../lib/emoji-markup";
import {
	cantGive,
	giveRoles,
	giverOf,
	loadRanker,
	mayGive,
	type Ranker,
	rolesToGive,
	splitByHas,
} from "./grant";
import { quickrankCommand } from "./panel";
import { ranksOf, roleMentions, type Rank } from "./ranks";
import type {
	ChannelId,
	GuildId,
	MessageId,
	RoleId,
	UserId,
} from "../../../lib/snowflake";

const log = logger("quickrank");

const CANT_RANK =
	"You need the **Manage Roles** permission or the quickrank role to give ranks.";

/** Whether the ctx's user may give ranks at all (Manage Roles or the quickrank role). */
const ranking = (ctx: Ctx): Promise<Ranker | undefined> =>
	ctx.guild ? loadRanker(ctx, ctx.guild.id) : Promise.resolve(undefined);

/** The ranks the ctx's user may give, highest first. */
function ranksFor(ctx: Ctx, r: Ranker): Rank[] {
	return ranksOf(ctx.guilds, r.guildId, r.config).filter(
		(rank) =>
			!!ctx.guilds.role(r.guildId, rank.role) &&
			mayGive(ctx, r, rank.role),
	);
}

const roleName = (ctx: Ctx, guildId: GuildId, id: RoleId) =>
	ctx.guilds.role(guildId, id)?.name ?? "deleted role";

/** The first line of the message, short enough for the form. */
function quotedLine(m: FetchedMessage): string {
	const short = firstLine(m.content);
	return short ? `> ${short}` : "> *(no text)*";
}

/** A time typed in the form: 9:41, 1:02:03, or 9m 41s. */
function parseTypedTime(text: string): number | undefined {
	const clock = /^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/.exec(
		text.trim(),
	);
	if (clock)
		return (
			(Number(clock[1] ?? 0) * 3600 +
				Number(clock[2]) * 60 +
				Number(clock[3])) *
			1000
		);
	const r = durationFromText(text);
	return "error" in r || r.rest ? undefined : r.ms;
}

// ---------------------------------------------------------------- the panel

/** Discord allows 40 components in a message: 4 rows of 5 rank buttons, then a select. */
const MAX_BUTTONS = 20;
/** Past the buttons, a select per 25 ranks: 4 rows of them fit beside the time button. */
const MAX_SELECTS = 4;
const MAX_IN_SELECTS = MAX_SELECTS * MAX_SELECT_OPTIONS;

type Choice = { role: RoleId; label: string; emoji?: string; has: boolean };

type GiveState = {
	channel: ChannelId;
	message: MessageId;
	member: UserId;
	snippet: string;
	ranks: Choice[];
	/** "SUB-10 also gives SUB-15 and SUB-20", one per rank that gives more */
	also: string[];
	timed: boolean;
	/** given: the roles, and the announcement unless Discord refused it */
	given?: Given;
	/** with `given`: Undo took them back (stageOf reads the two) */
	undone?: boolean;
};
type Given = { roles: RoleId[]; announcement?: MessageId };

/** Where the panel is: picking a rank, given (with Undo), or taken back. */
type Stage = { t: "picking" } | { t: "given" | "undone"; given: Given };
const stageOf = (s: GiveState): Stage =>
	s.given
		? { t: s.undone ? "undone" : "given", given: s.given }
		: { t: "picking" };

type GiveMsg =
	| { t: "give"; role: RoleId }
	/** part: which of the selects, for each needs its own custom_id */
	| { t: "pick"; part: number; values: RoleId[] }
	| { t: "time" }
	| { t: "undo" };

const GIVE_TAG = { give: "g", pick: "p", time: "t", undo: "u" } as const;

function renderGive(s: GiveState) {
	const stage = stageOf(s);
	if (stage.t !== "picking") {
		const given = humanList(roleMentions(stage.given.roles), "and");
		return layout<GiveMsg>([
			container<GiveMsg>({}, [
				textBlock(
					raw(
						stage.t === "undone"
							? `Took ${given} back from <@${s.member}>.`
							: `Gave <@${s.member}> ${given}.\n-# ${stage.given.announcement ? "I posted it under their message." : "Discord didn't let me post it in that channel."}`,
					),
				),
			]),
			...(stage.t === "undone"
				? []
				: [
						row<GiveMsg>(
							button({
								label: "Undo",
								emoji: "↩️",
								on: { t: "undo" },
							}),
						),
					]),
		]);
	}
	const buttons = s.ranks.length <= MAX_BUTTONS;
	const rows = [];
	if (buttons)
		for (let i = 0; i < s.ranks.length; i += 5)
			rows.push(
				row<GiveMsg>(
					...s.ranks.slice(i, i + 5).map((r) =>
						button<GiveMsg>({
							label: r.label,
							...(r.emoji ? { emoji: r.emoji } : {}),
							disabled: r.has,
							on: { t: "give", role: r.role },
						}),
					),
				),
			);
	else {
		const shown = s.ranks.slice(0, MAX_IN_SELECTS);
		const parts = Math.ceil(shown.length / MAX_SELECT_OPTIONS);
		for (let part = 0; part < parts; part++) {
			const from = part * MAX_SELECT_OPTIONS;
			const ranks = shown.slice(from, from + MAX_SELECT_OPTIONS);
			rows.push(
				row<GiveMsg>(
					select<GiveMsg>({
						placeholder:
							parts === 1
								? "Choose a rank"
								: `Choose a rank (${from + 1} to ${from + ranks.length})`,
						options: ranks.map((r) => ({
							label: r.label,
							value: r.role,
							...(r.emoji ? { emoji: r.emoji } : {}),
							...(r.has
								? { description: "They have it already" }
								: {}),
						})),
						on: { t: "pick", part, values: [] },
					}),
				),
			);
		}
	}
	const notes = [
		...(s.ranks.length > MAX_IN_SELECTS
			? [
					`Only the first ${MAX_IN_SELECTS} ranks fit here: give the others with \`rank\`.`,
				]
			: []),
		...s.also,
		...(s.ranks.some((r) => r.has)
			? ["Greyed out: they have it already."]
			: []),
	];
	return layout<GiveMsg>([
		container<GiveMsg>({}, [
			textBlock(
				raw(
					`Give <@${s.member}> a rank for their message:\n${s.snippet}${notes.length ? `\n-# ${notes.join(" · ")}` : ""}`,
				),
			),
			...rows,
		]),
		...(s.timed
			? [
					row<GiveMsg>(
						button({
							label: "Type their time",
							emoji: "⏱️",
							on: { t: "time" },
						}),
					),
				]
			: []),
	]);
}

function timeForm() {
	return modal<GiveMsg>({
		title: "Their time",
		keepDraft: false,
		items: [
			labelled({
				label: "Time",
				description:
					"Like 9:41 or 12m 5s: gives the timed rank it's under.",
				key: "time",
				input: textInput({ placeholder: "9:41", maxLength: 20 }),
			}),
		],
		on: { t: "time" },
	});
}

/** The member who sent the message; undefined for the bot's own, or one who left. */
async function authorMember(ctx: GuildCtx, m: FetchedMessage) {
	if (m.authorId === ctx.guilds.botUserId) return undefined;
	return await ctx.discord.member(ctx.guild.id, m.authorId);
}

/** The panel's state for a member's message, before anything is given. */
async function initialState(
	ctx: GuildCtx,
	r: Ranker,
	ranks: Rank[],
	m: FetchedMessage,
	memberRoles: readonly RoleId[],
): Promise<GiveState> {
	const name = (id: RoleId) => roleName(ctx, r.guildId, id);
	// a button shows a custom emoji by its id; the name is for everywhere else
	const emojiOf = async (id: string) => {
		const e = await loadEmoji(ctx, r.guildId, id);
		return e ? customEmojiMarkup(e) : id;
	};
	const emojis = await Promise.all(
		ranks.map(async (x) => (x.emoji ? await emojiOf(x.emoji) : undefined)),
	);
	return {
		channel: m.channelId,
		message: m.id,
		member: m.authorId,
		snippet: quotedLine(m),
		ranks: ranks.map((x, i) => ({
			role: x.role,
			label: name(x.role).slice(0, 80),
			...(emojis[i] ? { emoji: emojis[i] } : {}),
			has: memberRoles.includes(x.role),
		})),
		also: ranks
			.filter((x) => x.gives.length)
			.slice(0, 5)
			.map(
				(x) =>
					`${name(x.role)} also gives ${humanList(x.gives.map(name), "and")}`,
			),
		timed: ranks.some((x) => x.time !== undefined),
	};
}

/** Whether the ranks fit in the interpunct menu itself, one button each. */
const inMenu = (ranks: Rank[]) => ranks.length <= MAX_CHOICES;

export const giveAction = messageAction({
	id: "rank",
	label: "Give a rank",
	// its own button only when the menu can't give every rank: too many, or a time to type
	async offer(ctx, m) {
		if (!inServer(ctx) || m.authorId === ctx.guilds.botUserId) return false;
		const r = await ranking(ctx);
		const ranks = r ? ranksFor(ctx, r) : [];
		return (
			ranks.length > 0 &&
			(!inMenu(ranks) || ranks.some((x) => x.time !== undefined))
		);
	},
	// otherwise each rank is a button in the menu: one press gives it
	async choices(ctx, m) {
		if (!inServer(ctx) || m.authorId === ctx.guilds.botUserId) return [];
		const r = await ranking(ctx);
		const ranks = r ? ranksFor(ctx, r) : [];
		if (!r || !ranks.length || !inMenu(ranks)) return [];
		const member = await authorMember(ctx, m);
		if (!member) return [];
		return (await initialState(ctx, r, ranks, m, member.roles)).ranks.map(
			(x) => ({
				label: `Give ${x.label}`.slice(0, 80),
				value: x.role,
				...(x.emoji ? { emoji: x.emoji } : {}),
				...(x.has ? { disabled: true } : {}),
			}),
		);
	},
	async run(ctx, m, choice) {
		// offered only in servers (offer and choices above)
		if (!inServer(ctx)) return fail("This only works in a server.");
		const r = await ranking(ctx);
		if (!r) return fail(CANT_RANK);
		const ranks = ranksFor(ctx, r);
		if (!ranks.length)
			return fail(
				`There are no ranks you can give. To set them up, use ${(await callOf(ctx, quickrankCommand)).markdown}.`,
			);
		const member = await authorMember(ctx, m);
		if (!member)
			return fail("The member who sent that message left the server.");
		const state = await initialState(ctx, r, ranks, m, member.roles);
		if (choice === undefined)
			return await givePanel.create(ctx, state, {
				visibility: "private",
			});
		// a rank's button in the menu: give it, then the same panel with its Undo
		// the choice is a rank's role (choices above)
		const result = await give(ctx, state, new Set([choice as RoleId]));
		if ("response" in result) return result.response;
		return await givePanel.create(
			ctx,
			{ ...state, given: result.given },
			{ visibility: "private" },
		);
	},
});

// ---------------------------------------------------------------- giving

/** Gives the picked ranks (and what they give); the roles given, or why not. */
async function give(
	ctx: Ctx,
	s: GiveState,
	picked: Set<RoleId>,
): Promise<{ given: GiveState["given"] } | { response: Response }> {
	const r = await ranking(ctx);
	if (!r)
		return {
			response: fail(CANT_RANK),
		};
	const allowed = new Set(ranksFor(ctx, r).map((x) => x.role));
	if (![...picked].every((id) => allowed.has(id)))
		return { response: fail("That rank can't be given any more.") };
	const member = await ctx.discord.member(r.guildId, s.member);
	if (!member) return { response: fail("That member left the server.") };
	const ranked = rolesToGive(
		ctx,
		r.guildId,
		r.config,
		[...picked],
		member.roles,
	);
	for (const role of ranked) {
		if (role.deleted)
			return { response: fail("One of those roles was deleted.") };
		if (role.has) continue;
		const refused = await cantGive(ctx, role.id, r.isManager);
		if (refused) return { response: refused };
	}
	const roles = splitByHas(ranked);
	if (!roles.give.length)
		return {
			response: reply(
				raw(
					`<@${s.member}> has ${humanList(roleMentions(roles.has.map((x) => x.id)), "and")} already.`,
				),
				{ visibility: "private" },
			),
		};
	await giveRoles(ctx, r.guildId, member, roles.give, giverOf(ctx));
	// a reply to the run: it pings the member, not the roles or the verifier
	const text = new Text(
		`<@${s.member}> got ${humanList(roleMentions(highestFirst(roles.give).map((x) => x.id)), "and")} for this, from <@${ctx.user.id}>.`,
		{ users: [s.member], roles: [], everyone: false },
	);
	const announcement = await announce(ctx, s, text);
	return {
		given: {
			roles: highestFirst(roles.give).map((x) => x.id),
			...optional("announcement", announcement),
		},
	};
}

/**
 * Posts the announcement under the member's message, or on its own if that message was
 * deleted meanwhile. When Discord refuses the post the roles stay given: the panel says
 * it couldn't post, and Undo still takes them back.
 */
async function announce(
	ctx: Ctx,
	s: GiveState,
	text: Text,
): Promise<MessageId | undefined> {
	const refused = (e: unknown) => {
		if (!refusedForPermission(e)) throw e;
		log.warn("discord refused the announcement", {
			guild: ctx.guild?.id,
			channel: s.channel,
		});
		return undefined;
	};
	try {
		return (
			await ctx.discord.send(s.channel, {
				text,
				replyTo: s.message,
				replyPing: false,
			})
		).id;
	} catch (e) {
		const error = discordErrorCode(e);
		// a reply to a deleted message is an invalid form body
		if (
			error !== RESTJSONErrorCodes.InvalidFormBodyOrContentType &&
			error !== RESTJSONErrorCodes.UnknownMessage
		)
			return refused(e);
	}
	return ctx.discord.send(s.channel, { text }).then((m) => m.id, refused);
}

/** The timed rank a typed time is under (the ranks under it come with it). */
async function timedRank(
	ctx: Ctx,
	typed: string,
): Promise<{ role: RoleId } | { response: Response }> {
	const r = await ranking(ctx);
	const ms = parseTypedTime(typed);
	if (ms === undefined)
		return {
			response: warning(
				`I can't read ${code(typed).markdown} as a time: try something like \`9:41\` or \`12m 5s\`.`,
			),
		};
	const fits = (r ? ranksFor(ctx, r) : [])
		.flatMap(({ role, time }) =>
			time !== undefined && ms < time ? [{ role, time }] : [],
		)
		.sort((a, b) => a.time - b.time)[0];
	return fits
		? { role: fits.role }
		: {
				response: warning(
					`No timed rank is for a time of ${code(typed).markdown}.`,
				),
			};
}

async function takeBack(
	ctx: Ctx,
	s: GiveState,
	given: Given,
): Promise<Response | undefined> {
	const r = await ranking(ctx);
	if (!r)
		return fail(
			"You need the **Manage Roles** permission or the quickrank role to take ranks back.",
		);
	const roles = given.roles;
	for (const id of roles) {
		if (!ctx.guilds.role(r.guildId, id)) continue;
		const refused = await cantGive(ctx, id, r.isManager);
		if (refused) return refused;
	}
	const taker = giverOf(ctx);
	for (const id of roles)
		if (ctx.guilds.role(r.guildId, id))
			await ctx.discord.removeRole(
				r.guildId,
				s.member,
				id,
				auditReason("Taken back", taker),
			);
	const announcement = given.announcement;
	if (!announcement) return undefined;
	try {
		await ctx.discord.editText(
			s.channel,
			announcement,
			new Text(
				`~~<@${s.member}> got ${humanList(roleMentions(roles), "and")} for this.~~ Taken back by <@${ctx.user.id}>.`,
				{ users: [], roles: [], everyone: false },
			),
		);
	} catch (e) {
		// the announcement was deleted, or the bot can't edit it there any more: the roles
		// are taken back all the same, and the panel says so
		const error = discordErrorCode(e);
		if (
			error === RESTJSONErrorCodes.UnknownMessage ||
			error === RESTJSONErrorCodes.UnknownChannel
		)
			log.debug("announcement gone", { channel: s.channel });
		else if (refusedForPermission(e))
			log.warn("discord refused the announcement edit", {
				guild: r.guildId,
				channel: s.channel,
				err: e,
			});
		else throw e;
	}
	return undefined;
}

export const givePanel = element<GiveState, GiveMsg, InServer>({
	kind: "QUICKRANK_GIVE",
	requires: { guild: true },
	encode: (msg) =>
		msg.t === "give"
			? [GIVE_TAG.give, msg.role]
			: msg.t === "pick"
				? [GIVE_TAG.pick, String(msg.part)]
				: [GIVE_TAG[msg.t]],
	decode([tag, a, ...rest]) {
		switch (tag) {
			case GIVE_TAG.give:
				// the ids are the ones the bot put in its own custom_id
				return a && /^\d+$/.test(a)
					? { t: "give", role: a as RoleId }
					: undefined;
			// a select's choice comes after its parts
			case GIVE_TAG.pick: {
				// a select's part (one digit) comes before its values; an id without one
				// is read as part 0
				const parted = a !== undefined && /^\d$/.test(a);
				const values = parted ? rest : a ? [a, ...rest] : [];
				return {
					t: "pick",
					part: parted ? Number(a) : 0,
					values: values as RoleId[],
				};
			}
			case GIVE_TAG.time:
				return { t: "time" };
			case GIVE_TAG.undo:
				return { t: "undo" };
			default:
				return undefined;
		}
	},
	render: renderGive,
	async update(s, msg, ctx) {
		const stage = stageOf(s);
		if (msg.t === "undo") {
			if (stage.t !== "given") return {};
			const refused = await takeBack(ctx, s, stage.given);
			return refused
				? { response: refused }
				: { state: { ...s, undone: true } };
		}
		if (stage.t !== "picking") return {};
		let role: RoleId | undefined;
		if (msg.t === "time") {
			// the button opens the form; the form's answer comes back here
			if (!ctx.input?.fields.has("time")) return { modal: timeForm() };
			const fit = await timedRank(ctx, ctx.input.text("time"));
			if ("response" in fit) return { response: fit.response };
			role = fit.role;
		} else role = msg.t === "give" ? msg.role : msg.values[0];
		if (!role) return {};
		const result = await give(ctx, s, new Set([role]));
		if ("response" in result) return { response: result.response };
		return { state: { ...s, given: result.given } };
	},
});
