import Info from "../Info";
import { safe } from "../../messages";

export const settingsMessages = {
	autospace_enabled: (info: Info): string =>
		`When you make a new channel or edit an existing channel, all dashes will be replaced with spaces. To disable this, use
\`\`\`
${info.prefix}space channels disable
\`\`\``,
	autospace_disabled: (info: Info): string =>
		`Channels will no longer have spaces added to their names.`,
	show_errors_set: (
		info: Info,
		showErrors: "always" | "admins" | "never",
		unknownCommandMessages: "always" | "admins" | "never",
	): string =>
		showErrors === "always"
			? `Errors will be shown to all users.${
					unknownCommandMessages === "never"
						? `\n> Unknown command errors are currently hidden. To show them for admins or all users, use \`${info.prefix}set showunknowncommand always\` or \`${info.prefix}set showunknowncommand admins\``
						: ""
				}`
			: showErrors === "admins"
				? `Bot errors will only be shown to members with the \`Manage Server\` permission.${
						unknownCommandMessages === "always"
							? `\n> Unknown command errors will still be shown to all users. To show them for admins or disable them entirely, use \`${info.prefix}set showunknowncommand admins\` or \`${info.prefix}set showunknowncommand never\``
							: ""
					}`
				: showErrors === "never"
					? `Bot errors will never be shown. If a command is not working and not giving any output, try re-enabling command errors with \`${
							info.prefix
						}set show errors always\`.${
							unknownCommandMessages === "always"
								? `\n> Unknown command errors will still be shown to all users. To show them for admins only or disable them entirely, use \`${info.prefix}set show unknown command admins\` or \`${info.prefix}set show unknown command never\``
								: ""
						}`
					: `this should never happen`,
	no_prefix_provided: (info: Info): string =>
		safe`The current prefix for this server is ${info.prefix}. To change it, use \`${info.prefix}set prefix new_prefix\``,
	prefix_updated: (info: Info, newPrefix: string): string =>
		// a prefix ending in a letter or digit (`hey bot`) needs a space before the command
		safe`Prefix changed to ${newPrefix}.\n> Try it out with \`${/[\p{L}\p{N}]$/u.test(newPrefix) ? newPrefix + " " : newPrefix}test\`.`,
	show_errors_usage: (
		info: Info,
		showErrors: "always" | "admins" | "never",
	): string =>
		`Error messages are currently ${
			showErrors === "always"
				? "shown to all users"
				: showErrors === "admins"
					? "shown to members with the `Manage Server` permission"
					: showErrors === "never"
						? "never shown"
						: "this should never happen"
		}. To change this, use \`${
			info.prefix
		}set show errors always|admins|never\``,
	unknown_commands_set: (
		info: Info,
		unknownCommandMessages: "always" | "admins" | "never",
		showErrors: "always" | "admins" | "never",
	): string =>
		unknownCommandMessages === "always"
			? `Unknown command messages will be shown to all users.`
			: unknownCommandMessages === "admins"
				? `Unknown command messages will only be shown to members with the \`Manage Server\` permission.`
				: unknownCommandMessages === "never"
					? `Unknown command messages will be hidden. If a command is not working and not giving any output, try re-enabling unknown command messages with \`${info.prefix}set show unknown command always\``
					: `this should never happen`,
	unknown_commands_usage: (
		info: Info,
		unknownCommandMessages: "always" | "admins" | "never",
	): string =>
		`Unknown command messages are currently ${
			unknownCommandMessages === "always"
				? "shown to all users"
				: unknownCommandMessages === "admins"
					? "shown to members with the `Manage Server` permission"
					: unknownCommandMessages === "never"
						? "never shown"
						: "this should never happen"
		}. To change this, use \`${
			info.prefix
		}set show unknown command always|admins|never\``,
};
