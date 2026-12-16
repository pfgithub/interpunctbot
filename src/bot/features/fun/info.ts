// members, userinfo and stats: counts and dates about the server, someone, and the bot.
// /members and /userinfo are the slash forms: /members answers in the channel, as the text
// form does; /userinfo answers only you (looking someone up is often a moderator's check).

import { durationFormat, uptimeFormat } from "../../../lib/duration-format";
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
	layout,
	raw,
	reply,
	roleDisplay,
	section,
	textBlock,
	thumbnail,
	type Command,
	type Ctx,
	funOn,
} from "../../framework";
import { everyoneRole, snowflakeTime } from "../../../lib/snowflake";
import { plural } from "../../../lib/text";

const log = logger("stats");

/** `<t:…:R> <t:…>`: a time as Discord shows it to each reader, relative and absolute. */
const when = (ms: number) => {
	const s = Math.floor(ms / 1000);
	return `<t:${s}:R> <t:${s}>`;
};

export const members = command({
	name: "members",
	docs: {
		path: "/help/fun/members",
		description:
			"Count the members of this server, or the members who have a role.",
		extendedDescription:
			"With a role, it also shows what share of the server has it. If several roles have that name, you get one line for each.",
		examples: ["members", "members {Role|cool}"],
	},
	args: {
		role: arg.optional(
			arg.roles({
				description: "Count only members with this role",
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
	docs: {
		path: "/help/fun/userinfo",
		description:
			"Show when someone joined Discord and when they joined this server.",
		extendedDescription:
			"The slash form answers only you; the text form answers in the channel. Mentions in the answer don't ping.",
		examples: ["userinfo {Atmention|owner}"],
	},
	args: { user: arg.user({ description: "Who to look up" }) },
	requires: { ...funOn, guild: true },
	async run(ctx, { user }) {
		const member = await ctx.discord.member(ctx.guild.id, user.id); // requires.guild
		const lines = [
			`## Info about <@${user.id}>`,
			`Joined Discord ${when(snowflakeTime(user.id))}`,
			// someone who isn't in the server has no join date
			member
				? `Joined this server ${when(member.joinedAt)}`
				: "-# Not a member of this server",
		];
		const avatar = (member?.user ?? (await ctx.discord.user(user.id)))
			?.avatarUrl;
		const card = layout([
			container({}, [
				avatar
					? section(
							lines.map((line) => raw(line)),
							thumbnail(avatar, { description: "Their avatar" }),
						)
					: textBlock(raw(lines.join("\n"))),
			]),
		]);
		return reply(card, {
			visibility: ctx.surface === "text" ? "public" : "private",
		});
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

/** How long the bot has been up, as `ip!stats` shows it. */
export function uptimeText(now: number, readyTime: ReadyTime): string {
	const at = readyTime.at();
	return at === undefined ? "not ready yet" : uptimeFormat(now - at);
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
			examples: ["stats"],
		},
		args: {},
		requires: funOn,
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
> **Uptime**: ${uptimeText(ctx.now(), readyTime)}${shards}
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
