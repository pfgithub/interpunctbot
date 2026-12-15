// members, userinfo and stats: counts and dates about the server, someone, and the bot.

import { durationFormat, uptimeFormat } from "../../../lib/duration-format";
import type { ReadyTime } from "../../ready-time";
import { logger } from "../../../observability/log";
import type {
	ProcessCounts,
	ProcessStats,
} from "../../../observability/stats-ipc";
import {
	arg,
	command,
	raw,
	reply,
	roleDisplay,
	type Command,
	type Ctx,
} from "../../framework";
import { everyoneRole, snowflakeTime } from "../../../lib/snowflake";
import { plural } from "../../../lib/text";
import { fun } from "./requires";

const log = logger("stats");

/** `<t:…:R> <t:…>`: a time as Discord shows it to each reader, relative and absolute. */
const when = (ms: number) => {
	const s = Math.floor(ms / 1000);
	return `<t:${s}:R> <t:${s}>`;
};

export const members = command({
	name: "members",
	slash: false,
	docs: {
		args: { roles: "role" },
		path: "/help/fun/members",
		description:
			"Count the members of this server, or the members who have a role.",
		extendedDescription:
			"With a role, it also shows what share of the server has it. If several roles have that name, you get one line for each.",
		examples: [
			{ in: "members", out: "This server has 4 members" },
			{
				in: "members {Role|cool}",
				out: "This server has 1 member with the role {Role|cool} (25.0%)",
			},
		],
	},
	args: {
		roles: arg.optional(
			arg.roles({
				description: "Count only members with this role",
				fuzzy: true,
			}),
		),
	},
	requires: { ...fun, guild: true },
	async run(ctx, { roles }) {
		const guildId = ctx.guild.id; // requires.guild
		const total = ctx.guilds.memberCount(guildId);
		if (total === undefined)
			throw new Error("members: the member count isn't known");
		if (!roles)
			return reply(
				raw(
					`This server has ${total.toLocaleString("en-US")} ${plural(total, "member")}`,
				),
			);
		const counts = await ctx.discord.roleMemberCounts(guildId);
		return reply(
			raw(
				roles
					.map((role) => {
						// Discord's counts leave out @everyone (its id is the guild's): everyone has it
						const n =
							role.id === everyoneRole(guildId)
								? total
								: (counts.get(role.id) ?? 0);
						const share = (n / total).toLocaleString("en-US", {
							style: "percent",
							minimumSignificantDigits: 3,
							maximumSignificantDigits: 3,
						});
						return `This server has ${n.toLocaleString("en-US")} ${plural(n, "member")} with the role ${roleDisplay(ctx.guilds, guildId, role.id)} (${share})`;
					})
					.join("\n"),
			),
		);
	},
});

export const userinfo = command({
	name: "userinfo",
	slash: false,
	docs: {
		path: "/help/fun/userinfo",
		description:
			"Show when someone joined Discord and when they joined this server.",
		examples: [
			{
				in: "userinfo {Atmention|owner}",
				out: `Info about {Atmention|owner}
Joined discord 6 years ago September 13, 2020 12:26 PM
Joined this server 3 years ago November 14, 2023 10:13 PM`,
			},
		],
	},
	args: { user: arg.user({ description: "Who to look up" }) },
	requires: { ...fun, guild: true },
	async run(ctx, { user }) {
		const member = await ctx.discord.member(ctx.guild.id, user.id); // requires.guild
		return reply(
			raw(
				`Info about <@${user.id}>\nJoined discord ${when(snowflakeTime(user.id))}` +
					// someone who isn't in the server has no join date
					(member
						? `\nJoined this server ${when(member.joinedAt)}`
						: ""),
			),
		);
	},
});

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
			description:
				"Show how many servers inter·punct is in, how long it has been running and how fast it answered.",
			examples: [
				{
					in: "stats",
					out: "**Statistics**:\n> **Servers**: N total, N on this shard. Serving about N users.\n> **Uptime**: (how long it has been running)\n> **Handled in**: Nms.\n(then an edit adds how long the reply took to send)",
				},
			],
		},
		args: {},
		requires: fun,
		async run(ctx: Ctx) {
			const shard = ctx.guild && ctx.guilds.shardOf(ctx.guild.id);
			const all = await totals(processStats);
			const here = `${ctx.guilds.size.toLocaleString("en-US")} on this shard${shard === undefined ? "" : ` (id ${shard})`}`;
			const servers = all
				? `${all.servers.toLocaleString("en-US")} total, ${here}. Serving about ${all.users.toLocaleString("en-US")} users.`
				: `${here}.`;
			// one bot process lists no shards
			const shards =
				all && all.processes.length > 1
					? "\n> **Shards**: " +
						all.processes
							.map((p) => p.shardIds.join(":") + ": " + p.guilds)
							.join(", ")
					: "";
			const asked = ctx.textMessage
				? snowflakeTime(ctx.textMessage.id)
				: ctx.now();
			const text = `**Statistics**:
> **Servers**: ${servers}
> **Uptime**: ${uptimeFormat(ctx.now() - readyTime.since())}${shards}
> **Handled in**: ${ctx.now() - asked}ms.`;
			return reply(raw(text), {
				// then how long Discord took to show it
				onSent: async (sent) =>
					await ctx.discord.edit(sent.channelId, sent.messageId, {
						text: raw(
							text +
								"\n> **Took**: " +
								durationFormat(
									snowflakeTime(sent.messageId) - asked,
								) +
								" to send this message.",
						),
					}),
			});
		},
	});
}
