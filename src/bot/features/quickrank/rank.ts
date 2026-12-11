// `rank @member names` and /rank: gives a member the roles of the named ranks.

import {
	arg,
	canManageRole,
	command,
	docsError,
	docsUsage,
	manageRoleError,
	message,
	reply,
	type Ctx,
	type Response,
} from "../../framework";
import {
	giveRoles,
	isQuickrankManager,
	rankedMessage,
	rankedRoles,
	split,
} from "./grant";
import { quickrankConfig, type QuickrankConfig } from "./storage";

/**
 * The roles a comma-separated list of rank names gives: each name's role, and for sub-N
 * every < time rule of N minutes or more. A docs error path if a name isn't a rank.
 */
function rolesNamed(
	config: QuickrankConfig,
	names: string,
): string[] | { error: string } {
	const roles: string[] = [];
	for (const name of names
		.split(",")
		.map((w) => w.trim())
		.filter((w) => w)) {
		const lower = name.toLowerCase();
		// eslint-disable-next-line local/no-proto-key-lookup -- nameAlias is null-prototype (Database.getQuickrank)
		const named = config.nameAlias[lower];
		if (named) {
			roles.push(named.role);
			continue;
		}
		if (lower.startsWith("sub")) {
			const minutes = +name.substring(3).replace("-", "").trim();
			if (!minutes)
				return { error: "/errors/quickrank/invalid-sub-time" };
			for (const t of config.timeAlias)
				if (t.ltgt === "<" && minutes * 60_000 <= t.ms)
					roles.push(t.role);
			continue;
		}
		return { error: "/errors/quickrank/invalid-role" };
	}
	return roles;
}

export const rank = command({
	name: "rank",
	docs: {
		path: "/help/quickrank/rank",
		usage: "rank {Required|user} {Required|comma, separated, list, of, role, names}",
		description:
			"rank someone with a given list of roles. role names must be configured with quickrank.",
		examples: [],
	},
	args: {
		who: arg.user({ description: "Who to rank" }),
		ranks: arg.words({
			description: "What ranks to give. Comma separated list.",
		}),
	},
	requires: { guild: true },
	async run(ctx, { who, ranks }): Promise<Response> {
		const guildId = ctx.guild!.id;
		const member = await ctx.discord.member(guildId, who.id);
		if (!member)
			return await docsError(ctx, "/errors/quickrank/invalid-member");
		const config = await quickrankConfig(guildId);
		const explicit = rolesNamed(config, ranks);
		if ("error" in explicit) return await docsError(ctx, explicit.error);
		if (!explicit.length)
			return await docsUsage(ctx, "/help/quickrank/rank");

		const ranked = rankedRoles(
			ctx,
			guildId,
			config,
			explicit,
			member.roles,
		);
		const isManager = isQuickrankManager(config, ctx.user.roles);
		for (const role of ranked) {
			if (role.deleted)
				return await docsError(ctx, "/errors/quickrank/deleted-role");
			const refused = await cantGive(ctx, role.id, isManager);
			if (refused) return refused;
		}
		const roles = split(ranked);
		await giveRoles(ctx, guildId, member, roles.give, {
			id: ctx.user.id,
			name: ctx.user.displayName ?? ctx.user.name ?? "",
		});
		return reply(
			message(
				rankedMessage(
					ctx,
					guildId,
					ctx.user.id,
					member,
					roles,
					explicit,
				),
			),
		);
	},
});

/** Whether the runner (unless they have the quickrank role) and the bot may give the role. */
async function cantGive(
	ctx: Ctx,
	roleId: string,
	isManager: boolean,
): Promise<Response | undefined> {
	for (const who of isManager
		? (["bot"] as const)
		: (["runner", "bot"] as const)) {
		const can = canManageRole(ctx, roleId, who);
		if (can !== true) return await manageRoleError(ctx, who, can);
	}
	return undefined;
}
