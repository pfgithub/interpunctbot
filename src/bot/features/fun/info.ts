// members, userinfo and stats: counts and dates about the server, someone, and the bot.
// /members and /userinfo are the slash forms: /members answers in the channel, as the text
// form does; /userinfo answers only you (looking someone up is often a moderator's check).

import type { ReadyTime } from "../../framework/ready-time";
import { logger } from "../../../observability/log";
import type {
	ProcessCounts,
	ProcessStats,
} from "../../../observability/stats-ipc";
import {
	arg,
	command,
	container,
	joinText,
	layout,
	mention,
	reply,
	roleDisplay,
	section,
	textBlock,
	thumbnail,
	userMarkdown,
	type Catalog,
	type Command,
	type Ctx,
	type Text,
	funOn,
	userCommand,
} from "../../framework";
import {
	everyoneRole,
	snowflakeTime,
	type GuildId,
	type UserId,
} from "../../../lib/snowflake";

const log = logger("stats");

/** A time in seconds, as Discord's timestamps take it. */
const seconds = (ms: number) => Math.floor(ms / 1000);

export const members = command({
	name: "members",
	docs: {
		path: "/help/fun/members",
		description: (t) => t.fun.members.description,
		extendedDescription: (t) => t.fun.members.extendedDescription,
		examples: (t) => t.fun.members.examples,
	},
	args: {
		role: arg.optional(
			arg.roles({
				description: (t) => t.fun.members.role,
				fuzzy: true,
			}),
		),
	},
	requires: { ...funOn, guild: true },
	async run(ctx, { role: roles }) {
		const guildId = ctx.guild.id; // requires.guild
		const total = ctx.guilds.memberCount(guildId);
		if (total === undefined)
			throw new Error("members: the member count isn't known");
		if (!roles) return reply(ctx.t.fun.members.count(total));
		const counts = await ctx.discord.roleMemberCounts(guildId);
		return reply(
			joinText(
				roles.map((role) => {
					// Discord's counts leave out @everyone (its id is the guild's): everyone has it
					const n =
						role.id === everyoneRole(guildId)
							? total
							: (counts.get(role.id) ?? 0);
					return ctx.t.fun.members.withRole(
						n,
						// the role as a message names it (markdown)
						userMarkdown(roleDisplay(ctx.guilds, guildId, role.id)),
						n / total,
					);
				}),
				"\n",
			),
		);
	},
});

export const userinfo = command({
	name: "userinfo",
	docs: {
		path: "/help/fun/userinfo",
		description: (t) => t.fun.userinfo.description,
		extendedDescription: (t) => t.fun.userinfo.extendedDescription,
		examples: (t) => t.fun.userinfo.examples,
	},
	args: { user: arg.user({ description: (t) => t.fun.userinfo.user }) },
	requires: { ...funOn, guild: true },
	run: (ctx, { user }) => userCard(ctx, ctx.guild.id, user.id),
});

/** Apps → User info on a member: the same card, only for you. */
export const userinfoAction = userCommand({
	name: "User info",
	requires: { ...funOn, guild: true },
	run: (ctx, user) => userCard(ctx, ctx.guild.id, user.id),
});

/** When someone joined Discord and this server, with their avatar. */
async function userCard(ctx: Ctx, guildId: GuildId, userId: UserId) {
	const member = await ctx.discord.member(guildId, userId);
	const t = ctx.t.fun.userinfo;
	const lines = [
		t.heading(mention({ user: userId, ping: false })),
		t.joinedDiscord(seconds(snowflakeTime(userId))),
		// someone who isn't in the server has no join date
		member ? t.joinedServer(seconds(member.joinedAt)) : t.notAMember,
	];
	const avatar = (member?.user ?? (await ctx.discord.user(userId)))
		?.avatarUrl;
	const card = layout([
		container({}, [
			avatar
				? section(lines, thumbnail(avatar, { description: t.avatar }))
				: textBlock(joinText(lines, "\n")),
		]),
	]);
	return reply(card, {
		visibility: ctx.surface === "text" ? "public" : "private",
	});
}

/** Every bot process's numbers; undefined if the launcher doesn't answer. */
async function totals(
	processStats: ProcessStats,
): Promise<
	{ servers: number; users: number; processes: ProcessCounts[] } | undefined
> {
	try {
		const stats = await processStats.all();
		return {
			servers: stats.reduce((t, s) => t + s.guilds, 0),
			users: stats.reduce((t, s) => t + s.users, 0),
			processes: stats,
		};
	} catch (e) {
		log.warn("collecting the process stats failed", { err: e });
		return undefined;
	}
}

/** How long the bot has been up, as `ip!stats` shows it. */
export function uptimeText(t: Catalog, now: number, readyTime: ReadyTime) {
	const at = readyTime.at();
	return at === undefined
		? t.fun.stats.notReady
		: t.framework.format.uptime(now - at);
}

/** `ip!stats`, which shows how long the bot has been up. */
export function statsCommand(
	readyTime: ReadyTime,
	processStats: ProcessStats,
): Command {
	return command({
		name: "stats",
		slash: false,
		docs: {
			path: "/help/fun/stats",
			description: (t) => t.fun.stats.description,
			examples: (t) => t.fun.stats.examples,
			noExamples:
				"Its answer is the live numbers of the bot that answers (servers, users, uptime, timings): a recorded one would show the test bot's.",
		},
		args: {},
		requires: funOn,
		async run(ctx: Ctx) {
			const shard = ctx.guild && ctx.guilds.shardOf(ctx.guild.id);
			const all = await totals(processStats);
			const t = ctx.t.fun.stats;
			const servers = t.servers(
				t.here(ctx.guilds.size, shard),
				all && { servers: all.servers, users: all.users },
			);
			// one bot process lists no shards
			const shards =
				all && all.processes.length > 1 ? t.shards(all.processes) : "";
			const asked = ctx.textMessage
				? snowflakeTime(ctx.textMessage.id)
				: ctx.now();
			const text = t.text(
				servers,
				uptimeText(ctx.t, ctx.now(), readyTime),
				shards,
				ctx.now() - asked,
			);
			const card = (shown: Text) =>
				layout([container({}, [textBlock(shown)])]);
			return reply(card(text), {
				// then how long Discord took to show it
				onSent: async (sent) =>
					await ctx.discord.edit(
						sent.channelId,
						sent.messageId,
						card(
							t.took(
								text,
								ctx.t.framework.format.duration(
									snowflakeTime(sent.messageId) - asked,
								),
							),
						),
					),
			});
		},
	});
}
