// The owner's command for a server's autodelete rule limit.

import { arg, command, hiddenDocs, raw, reply } from "../../framework";
import { isSnowflake, type GuildId } from "../../../lib/snowflake";
import { loadRuleLimit, saveRuleLimit } from "./storage";

export const setautodeletelimit = command({
	name: "setautodeletelimit",
	slash: false,
	docs: {
		...hiddenDocs("/help/owner/setautodeletelimit", "setautodeletelimit"),
		args: { guild: "server id", limit: "new limit" },
	},
	args: {
		guild: arg.refine(arg.word({ description: "The server's id" }), {
			parse: (id) => (isSnowflake(id) ? (id as GuildId) : undefined),
			error: "That isn't a server id.",
		}),
		limit: arg.refine(
			arg.number({ description: "The new limit", integer: true }),
			{
				// 1 or more: a stored 0 reads as unset (the default), as it has since 2020, and
				// rows may hold one set that way
				parse: (n) => (Number.isInteger(n) && n >= 1 ? n : undefined),
				error: "The limit must be a whole number, 1 or more.",
			},
		),
	},
	requires: { runner: ["bot_owner"] },
	async run(_ctx, { guild, limit }) {
		const old = await loadRuleLimit(guild);
		await saveRuleLimit(guild, limit);
		return reply(
			raw(
				`Autodelete limit for [${guild}] updated from [${old}] to [${limit}]`,
			),
			{ tone: "success" },
		);
	},
});
