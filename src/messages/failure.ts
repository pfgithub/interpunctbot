import Info from "../Info";
import { safe, raw } from "../../messages";

export const failureMessages = {
	command_cannot_be_used_in_pms: (info: Info): string =>
		`This command cannot be used in PMs!
> **Support Server**: <https://interpunct.info/support>
> **About this Error**: <https://interpunct.info/command-cannot-be-used-in-pms>`,
	command_must_use_pms: (info: Info): string =>
		`PM me to use this command.
> **Support Server**: <https://interpunct.info/support>
> **About this Error**: <https://interpunct.info/command-must-use-pms>`,
	generic_internal_error: (info: Info, errorCode: string): string =>
		`An internal error occured while running this command.
For help, ask on the support server with your error code \`${errorCode}\`
> **Support Server**: <https://interpunct.info/support>
> **Error Code**: \`${errorCode}\``,
	missing_permissions_internal_error: (
		info: Info,
		errorCode: string,
	): string =>
		`${info.atme} does not have some of the permissions it needs to run this command.
For help, ask on the support server with your error code \`${errorCode}\`
> **Support Server**: <https://interpunct.info/support>
> **Error Code**: \`${errorCode}\``,
	command_not_found: (info: Info, command: string): string =>
		safe`Command \`${info.prefix}${command}\` not found. Type \`${raw(
			info.prefix,
		)}help\` for a list of commands.` +
		// (info.authorPerms.REMOVETHIS &&
		// !shownon[info.message.channel.id + "|" + info.message.author.id]
		// 	? ((shownon[
		// 		info.message.channel.id + "|" + info.message.author.id
		// 	  ] = true),
		// 	  "\n> Don't want to see this? Disable this message with `" +
		// 			safe`${info.prefix}set showunknowncommand never` +
		// 			"`.")
		// 	: ""),
		"", // too bad you don't get the notice anymore
	command_removed: (
		info: Info,
		old: string,
		version: string,
		description?: string,
	): string =>
		safe`The command \`${
			info.prefix
		}${old}\` has been removed as part  of inter·punct bot version ${version}.${raw(
			description ? `\n\n${description}` : "",
		)}	
> Join the support server to complain if this removal affects you: <https://interpunct.info/support>`,
};
