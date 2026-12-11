import { serverStartTime } from "../../lib/errors";
import { messages, safe, raw } from "../../../messages";
import { durationFormat, uptimeFormat } from "../../durationFormat";
import * as nr from "../../NewRouter";
import { a, AP } from "../argumentparser";
import { allProcessStats } from "../../ShardHelper";

nr.globalCommand(
	"/help/fun/members",
	"members",
	{
		usage: "members {Optional|{Role|role}}",
		description:
			"get the number of members on the server and optionally filter by a specific role",
		examples: [
			{
				in: "ip!members",
				out: "This server has 1,740 members.",
			},
			{
				in: "ip!members {Role|🕐︎ SUB-3}",
				out: "This server has 83 members with the role {Role|🕐︎ SUB-3} (4.77%)",
			},
		],
		perms: { fun: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		if (!info.guild) {
			return await info.error("something something pms");
		}
		if (!cmd) {
			await info.result(
				"This server has " +
					info.guild.memberCount.toLocaleString("en-US") +
					" members",
			);
		} else {
			const ap = await AP(
				{ cmd, info, help: "/help/fun/members" },
				...a.manyRoles(),
			);
			if (!ap) return;
			const [roles] = ap.result;

			const results: string[] = [];
			for (const role of roles) {
				if (info.guild.members.cache.size !== info.guild.memberCount) {
					await info.message.channel.sendTyping();
					await info.guild.members.fetch();
				}
				const rolemembers = role.members.size;
				results.push(
					"This server has " +
						rolemembers.toLocaleString("en-US") +
						" members with the role " +
						messages.role(role) +
						" (" +
						(
							rolemembers / info.guild.members.cache.size
						).toLocaleString("en-US", {
							style: "percent",
							minimumSignificantDigits: 3,
							maximumSignificantDigits: 3,
						}) +
						")",
				);
			}

			await info.result(results.join("\n"));
		}
	},
);

nr.globalCommand(
	"/help/fun/userinfo",
	"userinfo",
	{
		usage: "userinfo {Required|{Atmention|someuser}}",
		description: "gives some user info",
		examples: [],
		perms: { fun: true },
	},
	nr.list(nr.a.user()),
	async ([ussr], info) => {
		let l2o = "";
		if (info.guild) {
			const member = info.guild.members.resolve(ussr)!;
			const jat = member.joinedAt!.getTime();
			l2o = safe`\nJoined this server <t:${"" + Math.floor(jat / 1000)}:R> <t:${"" + Math.floor(jat / 1000)}>`;
		}
		const dat = ussr.createdAt.getTime();
		return await info.result(
			safe`Info about ${raw(
				ussr.toString(),
			)}\nJoined discord <t:${"" + Math.floor(dat / 1000)}:R> <t:${"" + Math.floor(dat / 1000)}>${raw(l2o)}`,
		);
	},
);

nr.globalCommand(
	"/help/fun/stats",
	"stats",
	{
		usage: "stats",
		description: "displays various statistics about the bot",
		examples: [
			{
				in: "stats",
				out: "{Atmention|you}, Statistics:\n{Blockquote|{Bold|Servers}: 1834 servers\n{Bold|Uptime}: 39m:37.128s\nTook 8ms, handling -1 db requests per second}",
			},
		],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const now = new Date().getTime();
		const shardv = info.guild ? ` (id ${info.guild.shardId})` : "";

		// every process: its shard ids and how many guilds/users it has (src/ShardHelper.ts)
		let totalServers = -1,
			totalMembers = -1;
		let values: { a: number[]; b: number }[] = [];
		try {
			const stats = await allProcessStats(info.message.client);
			totalServers = stats.reduce((t, s) => t + s.guilds, 0);
			totalMembers = stats.reduce((t, s) => t + s.users, 0);
			// one bot process lists no shards
			if (stats.length > 1)
				values = stats.map((s) => ({ a: s.ids, b: s.guilds }));
		} catch (ex) {
			console.log("failed to get shard stats", ex);
		}

		const msg = `**Statistics**:
> **Servers**: ${totalServers.toLocaleString()} total, ${
			info.message.client.guilds.cache.size
		} on this shard${shardv}. Serving about ${totalMembers.toLocaleString()} users.
> **Uptime**: ${uptimeFormat(now - serverStartTime)}
> **Shards**: ${values.map(({ a: ids, b: count }) => "" + ids.map((c) => "" + c).join(":") + ": " + count).join(", ")}
> **Handled in**: ${new Date().getTime() - info.other!.startTime}ms.`;
		const msgs = await info.result(msg);
		if (msgs && msgs[0] && info.raw_message)
			await msgs[0].edit(
				msg +
					"\n> **Took**: " +
					durationFormat(
						msgs[0].createdAt.getTime() -
							info.raw_message.createdAt.getTime(),
					) +
					" to send this message.",
			);
	},
);
