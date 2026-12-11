import { messages } from "../../messages";
import type Info from "../Info";
import * as nr from "../NewRouter";
import { dgToDiscord } from "../parseDiscordDG";
import { countEvent } from "../usage";

/**
 * A text command that is neither a command nor a custom command (the customCommands
 * feature answers those first): a help page, or an unknown command. Returns which, for the
 * usage counters (src/usage.ts).
 */
async function unknownCommandHandler(
	cmd: string,
	info: Info,
): Promise<"docs_page" | "unknown"> {
	const guildId = info.guild?.id;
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
