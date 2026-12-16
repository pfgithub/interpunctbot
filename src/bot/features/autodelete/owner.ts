// The owner's command for a server's autodelete rule limit.

import { arg, command, hiddenDocs, reply } from "../../framework";
import { isSnowflake, type GuildId } from "../../../lib/snowflake";
import { loadRuleLimit, saveRuleLimit } from "./storage";
// arg.refine's error is a string, read when the command is defined
import { en } from "./strings.en";

export const setautodeletelimit = command({
	name: "setautodeletelimit",
	slash: false,
	docs: {
		...hiddenDocs(
			"/help/owner/setautodeletelimit",
			(t) => t.autodelete.owner.description,
		),
		args: {
			guild: (t) => t.autodelete.owner.args.guild,
			limit: (t) => t.autodelete.owner.args.limit,
		},
	},
	args: {
		guild: arg.refine(
			arg.word({
				description: (t) => t.autodelete.owner.args.guildDescription,
			}),
			{
				parse: (id) => (isSnowflake(id) ? (id as GuildId) : undefined),
				error: en.owner.notAServerId,
			},
		),
		limit: arg.refine(
			arg.number({
				description: (t) => t.autodelete.owner.args.limitDescription,
				integer: true,
			}),
			{
				// 1 or more: a stored 0 reads as unset (the default), as it has since 2020, and
				// rows may hold one set that way
				parse: (n) => (Number.isInteger(n) && n >= 1 ? n : undefined),
				error: en.owner.notALimit,
			},
		),
	},
	requires: { runner: ["bot_owner"] },
	async run(ctx, { guild, limit }) {
		const old = await loadRuleLimit(guild);
		await saveRuleLimit(guild, limit);
		return reply(ctx.t.autodelete.owner.updated(guild, old, limit), {
			tone: "success",
		});
	},
});
