import { App, SlashCommandElement, SlashCommandGroup, u } from "./fancylib";

export function app(): App {
	return {
		message_context_menu: [],
		slash_commands: [
			(
				require("./user/commands/remindme") as typeof import("./user/commands/remindme")
			).default(),

			SlashCommandGroup({
				label: u("autopublish"),
				description: u("Automatically publish announcements"),
				children: [
					(
						require("./user/commands/autopublish/add") as typeof import("./user/commands/autopublish/add")
					).default(),
				],
			}),
		],
		guildSlashCommands: async (
			guild_id: string,
		): Promise<SlashCommandElement[]> => [],
	};
}
