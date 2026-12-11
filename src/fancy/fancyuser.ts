import { App, SlashCommandElement } from "./fancylib";

export function app(): App {
	return {
		message_context_menu: [],
		slash_commands: [],
		guildSlashCommands: async (
			guild_id: string,
		): Promise<SlashCommandElement[]> => [],
	};
}
