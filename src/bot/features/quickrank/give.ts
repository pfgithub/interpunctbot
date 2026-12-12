// UX PROPOSAL (branch only): Give a rank from the member's message. A moderator
// right-clicks (or long-presses) the message a member posted, like a speedrun submission,
// and picks Apps → interpunct → Give a rank. A form opens: the ranks they may give, each
// with its emoji and what it also gives, and, when the server has timed ranks, a box for
// the member's time. The announcement is a reply to that message, so the channel sees
// which run got which rank; the moderator gets a private Undo, which takes the roles back
// and says so on the announcement.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFromText } from "../../framework/duration";
import type { Modal } from "../../framework/message";
import {
	button,
	canManageRole,
	cantGiveRole,
	container,
	element,
	fail,
	labelled,
	layout,
	messageAction,
	modalText,
	raw,
	reply,
	route,
	row,
	textBlock,
	textInput,
	Text,
	type Ctx,
	type FetchedMessage,
	type Response,
} from "../../framework";
import {
	giveRoles,
	isQuickrankManager,
	rankedRoles,
	split,
	type RoleOf,
} from "./grant";
import { ranksOf, type Rank } from "./panel";
import { quickrankConfig, type QuickrankConfig } from "./storage";

/** Discord's limit for a select's options. */
const MAX_OPTIONS = 25;

type Ranking = { guildId: string; config: QuickrankConfig; isManager: boolean };

/** Whether the ctx's user may give ranks at all (Manage Roles or the quickrank role). */
async function ranking(ctx: Ctx): Promise<Ranking | undefined> {
	const guildId = ctx.guild?.id;
	if (!guildId) return undefined;
	const config = await quickrankConfig(guildId);
	const isManager = isQuickrankManager(config, ctx.user.roles);
	const perms = ctx.guilds.guildPermissions(
		guildId,
		ctx.user.id,
		ctx.user.roles,
	);
	const manageRoles =
		perms !== undefined && (perms & P.ManageRoles) === P.ManageRoles;
	return isManager || manageRoles
		? { guildId, config, isManager }
		: undefined;
}

/** The ranks the ctx's user may give, highest first. */
function ranksFor(ctx: Ctx, r: Ranking): Rank[] {
	return ranksOf(ctx, r.guildId, r.config).filter(
		(rank) =>
			!!ctx.guilds.role(r.guildId, rank.role) &&
			(r.isManager || canManageRole(ctx, rank.role, "runner") === true),
	);
}

const roleName = (ctx: Ctx, guildId: string, id: string) =>
	ctx.guilds.role(guildId, id)?.name ?? "deleted role";

const byPosition = (roles: readonly RoleOf[]) =>
	[...roles].sort((a, b) => b.position - a.position);

/** "a, b and c" */
function and(items: readonly string[]): string {
	if (items.length < 2) return items.join("");
	return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The first line of the message, short enough for the form. */
function snippet(m: FetchedMessage): string {
	const line = m.content.split("\n").find((l) => l.trim()) ?? "";
	const short = line.length > 120 ? line.slice(0, 119) + "…" : line;
	return short ? `> ${short}` : "> *(no text)*";
}

/** A time typed in the form: 9:41, 1:02:03, or 9m 41s. */
function timeOf(text: string): number | undefined {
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

// ---------------------------------------------------------------- the form

function giveForm(
	ctx: Ctx,
	r: Ranking,
	ranks: Rank[],
	target: FetchedMessage,
	memberRoles: readonly string[],
): Modal {
	const timed = ranks.some((x) => x.time !== undefined);
	const options = ranks.slice(0, MAX_OPTIONS).map((rank) => {
		const also = rank.gives.map((id) => roleName(ctx, r.guildId, id));
		const description = memberRoles.includes(rank.role)
			? "They have it already"
			: also.length
				? `Also gives ${and(also)}`
				: rank.time !== undefined
					? `For a time under ${Math.round(rank.time / 60_000)} minutes`
					: undefined;
		return {
			label: roleName(ctx, r.guildId, rank.role),
			value: rank.role,
			...(rank.emoji ? { emoji: rank.emoji } : {}),
			...(description ? { description: description.slice(0, 100) } : {}),
		};
	});
	return {
		title: "Give a rank",
		keepDraft: false,
		customId: giveRoute.id(target.channelId, target.id, target.authorId),
		items: [
			modalText(
				raw(`For <@${target.authorId}>'s message:\n${snippet(target)}`),
			),
			labelled({
				label: "Ranks",
				description: "Each one also gives the ranks under it.",
				key: "ranks",
				input: {
					type: "select",
					placeholder: "Choose ranks",
					min: 0,
					max: options.length,
					required: false,
					options,
				},
			}),
			...(timed
				? [
						labelled({
							label: "Or their time",
							description:
								"Like 9:41 or 12m 5s: gives the timed rank it's under.",
							key: "time",
							input: textInput({
								required: false,
								placeholder: "9:41",
								maxLength: 20,
							}),
						}),
					]
				: []),
		],
	};
}

/** Why this message gets no Give a rank: the bot's own, a member who left, … */
async function memberOf(ctx: Ctx, m: FetchedMessage) {
	if (m.authorId === ctx.guilds.botUserId) return undefined;
	return await ctx.discord.member(ctx.guild!.id, m.authorId);
}

export const giveAction = messageAction({
	id: "rank",
	label: "Give a rank",
	async offer(ctx, m) {
		if (!ctx.guild || m.authorId === ctx.guilds.botUserId) return false;
		const r = await ranking(ctx);
		return !!r && ranksFor(ctx, r).length > 0;
	},
	async run(ctx, m) {
		const r = await ranking(ctx);
		if (!r)
			return fail(
				"You need the **Manage Roles** permission or the quickrank role to give ranks.",
			);
		const ranks = ranksFor(ctx, r);
		if (!ranks.length)
			return fail(
				"There are no ranks you can give. To set them up, use `/quickrank`.",
			);
		const member = await memberOf(ctx, m);
		if (!member)
			return fail("The member who sent that message left the server.");
		return {
			kind: "modal",
			modal: giveForm(ctx, r, ranks, m, member.roles),
		};
	},
});

// ---------------------------------------------------------------- giving

const warn = (text: string) =>
	reply(raw(text), { visibility: "private", tone: "warning" });

export const giveRoute = route({
	prefix: "QUICKRANK_GIVE",
	requires: { guild: true },
	parse: ([channel, message, member]) =>
		channel && message && member ? { channel, message, member } : undefined,
	async handle(
		ctx,
		{ channel, message, member: memberId },
	): Promise<Response> {
		const r = await ranking(ctx);
		if (!r)
			return fail(
				"You need the **Manage Roles** permission or the quickrank role to give ranks.",
			);
		const ranks = ranksFor(ctx, r);
		const picked = new Set(ctx.input?.chosen("ranks") ?? []);
		const typed = ctx.input?.fields.has("time")
			? ctx.input.text("time")
			: "";
		if (typed.trim()) {
			const ms = timeOf(typed);
			if (ms === undefined)
				return warn(
					`I can't read \`${typed}\` as a time: try something like \`9:41\` or \`12m 5s\`.`,
				);
			// the lowest timed rank it's under: the ranks under it come with it
			const fits = ranks
				.filter((x) => x.time !== undefined && ms < x.time)
				.sort((a, b) => a.time! - b.time!)[0];
			if (!fits)
				return warn(`No timed rank is for a time of \`${typed}\`.`);
			picked.add(fits.role);
		}
		if (!picked.size) return warn("Choose a rank, or type their time.");
		const allowed = new Set(ranks.map((x) => x.role));
		if (![...picked].every((id) => allowed.has(id)))
			return fail("One of those ranks can't be given any more.");
		const member = await ctx.discord.member(r.guildId, memberId);
		if (!member) return fail("That member left the server.");
		const ranked = rankedRoles(
			ctx,
			r.guildId,
			r.config,
			[...picked],
			member.roles,
		);
		for (const role of ranked) {
			if (role.deleted) return fail("One of those roles was deleted.");
			if (role.has) continue;
			const refused = await cantGiveRole(
				ctx,
				role.id,
				r.isManager ? ["bot"] : ["runner", "bot"],
			);
			if (refused) return refused;
		}
		const roles = split(ranked);
		if (!roles.give.length)
			return reply(
				raw(
					`<@${memberId}> has ${and(roles.has.map((x) => `<@&${x.id}>`))} already.`,
				),
				{ visibility: "private" },
			);
		await giveRoles(ctx, r.guildId, member, roles.give, {
			id: ctx.user.id,
			name: ctx.user.displayName ?? ctx.user.name ?? "",
		});
		// a reply to the run: it pings the member, not the roles or the verifier
		const text = new Text(
			`<@${memberId}> got ${and(byPosition(roles.give).map((x) => `<@&${x.id}>`))} for this, from <@${ctx.user.id}>.`,
			{ users: [memberId], roles: [], everyone: false },
		);
		// under the member's message; on its own if it was deleted meanwhile
		const posted = await ctx.discord
			.send(channel, { text, replyTo: message, replyPing: false })
			.catch(() => ctx.discord.send(channel, { text }));
		return await undoPanel.create(
			ctx,
			{
				member: memberId,
				roles: byPosition(roles.give).map((x) => x.id),
				channel,
				announcement: posted.id,
			},
			{ visibility: "private" },
		);
	},
});

// ---------------------------------------------------------------- undo

type Given = {
	member: string;
	roles: string[];
	channel: string;
	announcement: string;
	undone?: boolean;
};

export const undoPanel = element<Given, "undo">({
	kind: "QUICKRANK_UNDO",
	requires: { guild: true },
	encode: () => ["u"],
	decode: ([t]) => (t === "u" ? "undo" : undefined),
	render(s) {
		const given = and(s.roles.map((id) => `<@&${id}>`));
		return layout<"undo">([
			container<"undo">({}, [
				textBlock(
					raw(
						s.undone
							? `Took ${given} back from <@${s.member}>.`
							: `Gave <@${s.member}> ${given}.\n-# I posted it under their message.`,
					),
				),
			]),
			...(s.undone
				? []
				: [
						row<"undo">(
							button({ label: "Undo", emoji: "↩️", on: "undo" }),
						),
					]),
		]);
	},
	async update(s, _msg, ctx) {
		if (s.undone) return {};
		const r = await ranking(ctx);
		if (!r)
			return {
				response: fail(
					"You need the **Manage Roles** permission or the quickrank role to take ranks back.",
				),
			};
		const guildId = r.guildId;
		for (const id of s.roles) {
			if (!ctx.guilds.role(guildId, id)) continue;
			const refused = await cantGiveRole(
				ctx,
				id,
				r.isManager ? ["bot"] : ["runner", "bot"],
			);
			if (refused) return { response: refused };
		}
		for (const id of s.roles)
			if (ctx.guilds.role(guildId, id))
				await ctx.discord.removeRole(
					guildId,
					s.member,
					id,
					`Taken back by <@${ctx.user.id}> (${ctx.user.displayName ?? ctx.user.name ?? ""})`,
				);
		await ctx.discord
			.editText(
				s.channel,
				s.announcement,
				new Text(
					`~~<@${s.member}> got ${and(s.roles.map((id) => `<@&${id}>`))} for this.~~ Taken back by <@${ctx.user.id}>.`,
					{ users: [], roles: [], everyone: false },
				),
			)
			.catch(() => undefined);
		return { state: { ...s, undone: true } };
	},
});
