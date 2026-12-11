import { Routes } from "discord.js";
import client from "../../bot";
import { messages } from "../../messages";
import type Info from "../Info";
import * as nr from "../NewRouter";
import { dgToDiscord } from "../parseDiscordDG";
import { handleList } from "../commands/quote";
import {
	getPanelByInfo,
	encodePanel,
	displayPanel,
} from "../commands/fun/buttongames/paneleditor";
import { countEvent } from "../usage";
import { assertNever } from "../lib/errors";

/**
 * A text command that isn't a built-in one: a custom command / quote list, a help page,
 * or an unknown command. Returns which, for the usage counters (src/usage.ts).
 */
async function unknownCommandHandler(
	cmd: string,
	info: Info,
): Promise<"custom_command" | "docs_page" | "unknown"> {
	const guildId = info.guild?.id;
	if (info.db) {
		const lists = await info.db.getCustomCommands(); // TODO info.db.lists
		const listNames = Object.keys(lists);
		for (const listName of listNames) {
			if (
				cmd.toLowerCase().startsWith(listName.toLowerCase()) &&
				(cmd.substr(listName.length).trim() !==
					cmd.substr(listName.length) ||
					!cmd.substr(listName.length))
			) {
				const args = cmd.substr(listName.length).trim();
				// eslint-disable-next-line local/no-proto-key-lookup -- listName is one of Object.keys(lists)
				const ll = lists[listName];
				// the type only: the name is user content
				countEvent("custom_command", ll.type, guildId);
				if (ll.type === "list") {
					await handleList(listName, ll.pastebin, args, info);
					return "custom_command";
				}
				if (ll.type === "command") {
					if (args) await info.error("No args.");
					else await info.result(ll.text);
					return "custom_command";
				}
				if (ll.type === "sendpanel") {
					if (info.guild == null) {
						await info.error("not in guid");
						return "custom_command";
					}
					const panelcont = await getPanelByInfo(
						info.guild.id,
						ll.guild_command_name,
					);
					if (panelcont == null) {
						await info.error(
							"Error displaying panel, it no longer exists. Named: [" +
								ll.guild_command_name +
								"]. tell a server mod to do command /delete or something.",
						);
						return "custom_command";
					}
					const display_res = displayPanel(
						encodePanel(panelcont.saved_state),
						info,
						"error",
					);
					if (display_res.result === "error") {
						await info.error(
							"Error displaying a panel: " + display_res.error,
						);
						return "custom_command";
					}

					await client.rest.post(
						Routes.channelMessages(info.message.channel.id),
						{
							body: display_res.message,
						},
					);
					return "custom_command";
				}
				assertNever(ll);
			}
		}
	}

	const autoResolution = "/" + cmd.trim().split(" ").join("/");
	const docsPage =
		nr.globalDocs["/help" + autoResolution] ||
		nr.globalDocs[autoResolution];
	if (docsPage) {
		const bodyText = dgToDiscord(docsPage.body, info);
		await info.result(
			// dgToDiscord(`{Var|bodyText}\n\n{Bold|Full Help}: {Link|${url}}`) // concept
			(
				bodyText +
				"\n\n" +
				"**Full Help**: <" +
				nr.docsURL(docsPage.path) +
				"?syntax=text" +
				">"
			).replace(/\n\n+/g, "\n\n"),
		);
		return "docs_page";
	}

	const unknownCommandMessages = info.db
		? await info.db.getUnknownCommandMessages()
		: "always";
	if (
		unknownCommandMessages === "always" ||
		(unknownCommandMessages === "admins" &&
			(await info.theyHavePermsToManageBot()))
	) {
		if (/^[^a-zA-Z]/.exec(cmd)) {
			// for people using different prefixes like $ so $10 doesn't trigger
			countEvent("unknown_command", "not_replied", guildId);
			return "unknown";
		}
		countEvent("unknown_command", "replied", guildId);
		await info.errorAlways(messages.failure.command_not_found(info, cmd));
		return "unknown";
	} // else do nothing
	countEvent("unknown_command", "not_replied", guildId);
	return "unknown";
}

export { unknownCommandHandler };
