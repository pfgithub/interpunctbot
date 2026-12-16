// `rank @member names` and /rank: gives a member the roles of the named ranks.

import {
	arg,
	type Choice,
	command,
	type Ctx,
	docsError,
	docsUsage,
	noAnswer,
	type Response,
} from "../../framework";
import { give, giveFromCommand } from "./give";
import { ownGet } from "../../../lib/safekeys";
import { loadQuickrankConfig, type QuickrankConfig } from "./storage";
import type { RoleId } from "../../../lib/snowflake";
import { MINUTE } from "../../../lib/time-units";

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
		const named = ownGet(config.byName, lower);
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
				if (t.when === "under" && minutes * MINUTE <= t.ms)
					roles.push(t.role);
			continue;
		}
		return { error: "/errors/quickrank/invalid-role" };
	}
	return roles;
}

/**
 * The rank names that start with (or else contain) the name being typed, the last of the
 * comma-separated ones: each choice is what's typed with that name in its place.
 */
async function suggestRanks(typed: string, ctx: Ctx): Promise<Choice[]> {
	if (!ctx.guild) return [];
	const config = await loadQuickrankConfig(ctx.guild.id);
	const parts = typed.split(",");
	const last = (parts.pop() ?? "").trim().toLowerCase();
	const before = parts.map((p) => p.trim()).filter((p) => p);
	const names = Object.values(config.byName)
		.map((n) => n.name)
		.sort((a, b) => a.localeCompare(b));
	const starting = names.filter((n) => n.toLowerCase().startsWith(last));
	const containing = names.filter(
		(n) =>
			!n.toLowerCase().startsWith(last) && n.toLowerCase().includes(last),
	);
	return (
		[...starting, ...containing]
			.map((n) => [...before, n].join(", "))
			// the framework leaves out what's too long, and keeps the first 25
			.map((v) => ({ name: v, value: v }))
	);
}

export const rankCommand = command({
	name: "rank",
	docs: {
		args: { who: "member" },
		path: "/help/quickrank/rank",
		description: "Give a member one or more quickrank roles by name.",
		extendedDescription:
			"Each name gives its role plus every role it provides. sub-N (or subN) gives every time rank of N minutes or more. Roles the member already has are skipped. The channel is told who got what, as with the other ways of giving a rank, and you get a private Undo (not on the text form). You need Manage Roles with your highest role above each role given, or the quickrank role. {Interpunct} needs Manage Roles and a role above them.\n\n{Heading|Common problems}\n- A usage error after sub-N → no time rank matches N. The times are in {Command|quickrank}.",
		examples: [
			"rank {Atmention|member} gold pot",
			"rank {Atmention|member} sub-10",
		],
	},
	args: {
		who: arg.user({ description: "The member to rank" }),
		ranks: arg.words({
			description:
				"Rank names, separated by commas, like sub-10, gold pot",
			autocomplete: suggestRanks,
		}),
	},
	requires: { guild: true },
	async run(ctx, { who, ranks }): Promise<Response> {
		const config = await loadQuickrankConfig(ctx.guild.id);
		const explicit = rolesNamed(config, ranks);
		if ("error" in explicit) return await docsError(ctx, explicit.error);
		if (!explicit.length)
			return await docsUsage(ctx, "/help/quickrank/rank");
		const picked = new Set(explicit);
		// the slash form answers as the menu on a message does: the channel is told, and
		// the giver gets Undo privately
		if (ctx.surface !== "text")
			return await giveFromCommand(ctx, who.id, picked);
		// a text command can't answer privately: the announcement is its answer
		const result = await give(
			ctx,
			{ channel: ctx.channelId, member: who.id },
			picked,
		);
		return "response" in result ? result.response : noAnswer;
	},
});
