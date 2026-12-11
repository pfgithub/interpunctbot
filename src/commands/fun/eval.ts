import { safe } from "../../../messages";
import Info from "../../Info";
import * as nr from "../../NewRouter";
import { stripMentions } from "../../lib/text";

// A joke: it never evaluates anything, it pattern-matches a few inputs.
nr.globalCommand(
	"/help/fun/eval",
	"eval",
	{
		usage: "eval {Required|javascript.code}",
		description: "evaluate javascript",
		examples: [
			{
				in: "eval {Code|client.guilds.cache.size}",
				out: "{Atmention|you}, 1824",
			},
		],
		perms: { fun: true, raw_message: true },
	},
	nr.passthroughArgs,
	async ([cmd], info) => {
		cmd = cmd.replace(/(^`|`$)/g, "").trim();
		if (cmd === "1 + 1") return await info.result("2");
		if (cmd === "client.guilds.cache.size")
			return await info.result(
				"" +
					info.message.client.guilds.cache.size.toLocaleString(
						"en-US",
					),
			);
		if (cmd === "client.token") return await info.error("no");
		if (cmd.startsWith('message.reply("') && cmd.endsWith('")')) {
			const origmsg = await info.result(
				'<a:loading:682804438783492139> Promise { <state>: "pending" }',
			);
			const armsg = await info.raw_message!.reply({
				content: stripMentions(cmd.substring(15, cmd.length - 2)),
				...Info.msgopts,
			});
			if (origmsg && origmsg[0])
				await origmsg[0].edit(
					"Message { author: " +
						info.atme +
						', content: "' +
						safe(armsg.content.substr(0, 50)) +
						'", createdAt: ' +
						armsg.createdAt.toString() +
						", ..." +
						(Object.keys(origmsg[0]).length - 3) +
						" more }",
				);
			return;
		}
		await info.error(
			"```diff\n- SyntaxError: expected expression, got ')'\n```",
		);
	},
);
