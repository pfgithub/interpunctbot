// `rank @member names` and /rank: gives a member the roles of the named ranks.

import {
	answerFirst,
	arg,
	command,
	docsError,
	docsUsage,
	message,
	reply,
	Text,
	type Response,
} from "../../framework";
import {
	cantGive,
	giveRoles,
	giverOf,
	rankAnnouncement,
	hasQuickrankRole,
	rolesToGive,
	splitByHas,
} from "./grant";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import type { RoleId } from "../../../lib/snowflake";

/**
 * The roles a comma-separated list of rank names gives: each name's role, and for sub-N
 * every < time rule of N minutes or more. A docs error path if a name isn't a rank.
 */
function rolesNamed(
	config: QuickrankConfig,
	names: string,
): RoleId[] | { error: string } {
	const roles: RoleId[] = [];
	for (const name of names
		.split(",")
		.map((w) => w.trim())
		.filter((w) => w)) {
		const lower = name.toLowerCase();
		// eslint-disable-next-line local/no-proto-key-lookup -- byName is null-prototype (quickrank storage)
		const named = config.byName[lower];
		if (named) {
			roles.push(named.role);
			continue;
		}
		if (lower.startsWith("sub")) {
			const minutes = +name.substring(3).replace("-", "").trim();
			// not a number, or not a time (0, or below it: sub--5)
			if (!(minutes > 0))
				return { error: "/errors/quickrank/invalid-sub-time" };
			for (const t of config.byTime)
				if (t.when === "under" && minutes * 60_000 <= t.ms)
					roles.push(t.role);
			continue;
		}
		return { error: "/errors/quickrank/invalid-role" };
	}
	return roles;
}

export const rankCommand = command({
	name: "rank",
	docs: {
		args: { who: "member" },
		path: "/help/quickrank/rank",
		description: "Give a member one or more quickrank roles by name.",
		extendedDescription:
			"Each name gives its role plus every role it provides. sub-N (or subN) gives every time rank of N minutes or more. Roles the member already has are skipped. You need Manage Roles with your highest role above each role given, or the quickrank role. {Interpunct} needs Manage Roles and a role above them.\n\n{Heading|Common problems}\n- A usage error after sub-N → no time rank matches N. The times are in {Command|quickrank}.",
		examples: [
			{
				in: "rank {Atmention|member} gold pot",
				out: "{Atmention|member}, You were given the role {Role|SUB-10} by {Atmention|you}",
			},
			{
				in: "rank {Atmention|member} sub-10",
				out: "{Atmention|member}, You were given the roles {Role|SUB-10}, {Role|SUB-15}, and {Role|SUB-20} by {Atmention|you}",
			},
			{
				custom: "When the member already has the role:\n{ExampleUserMessage|rank {Atmention|member} sub-10}\n{ExampleBotMessage|{Atmention|you}, No roles were given. member already has {Role|SUB-10}}",
			},
		],
	},
	args: {
		who: arg.user({ description: "The member to rank" }),
		ranks: arg.words({
			description:
				"Rank names, separated by commas, like sub-10, gold pot",
		}),
	},
	requires: { guild: true },
	async run(ctx, { who, ranks }): Promise<Response> {
		const guildId = ctx.guild.id;
		const member = await ctx.discord.member(guildId, who.id);
		if (!member)
			return await docsError(ctx, "/errors/quickrank/invalid-member");
		const config = await loadQuickrankConfig(guildId);
		const explicit = rolesNamed(config, ranks);
		if ("error" in explicit) return await docsError(ctx, explicit.error);
		if (!explicit.length)
			return await docsUsage(ctx, "/help/quickrank/rank");

		const ranked = rolesToGive(
			ctx,
			guildId,
			config,
			explicit,
			member.roles,
		);
		// the runner needn't be able to if they have the quickrank role
		const isManager = hasQuickrankRole(config, ctx.user.roles);
		for (const role of ranked) {
			if (role.deleted)
				return await docsError(ctx, "/errors/quickrank/deleted-role");
			if (role.has) continue;
			const refused = await cantGive(ctx, role.id, isManager);
			if (refused) return refused;
		}
		const roles = splitByHas(ranked);
		await giveRoles(ctx, guildId, member, roles.give, giverOf(ctx));
		const announcement = rankAnnouncement(ctx, {
			guildId,
			giverId: ctx.user.id,
			member,
			roles,
			explicit,
		});
		if (ctx.surface === "text") return reply(message(announcement));
		// on slash: ✓ privately, then the announcement in the channel, written as the text
		// command's reply
		return answerFirst(reply("✓", { visibility: "private" }), async () => {
			await ctx.discord.send(
				ctx.channelId,
				message(
					new Text(
						`<@${ctx.user.id}>, ${announcement.markdown}`,
						announcement.pings,
					),
				),
			);
		});
	},
});
