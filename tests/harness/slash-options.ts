// A slash command's options as Discord sends them in an interaction, for
// `discord.slashCommand`: a subcommand, a subcommand group, a string and a channel.

import { ApplicationCommandOptionType as Option } from "discord-api-types/v10";

export const subcommand = (name: string, options: unknown[] = []) => ({
	type: Option.Subcommand,
	name,
	options,
});
export const subcommandGroup = (name: string, options: unknown[]) => ({
	type: Option.SubcommandGroup,
	name,
	options,
});
export const stringOption = (name: string, value: string) => ({
	type: Option.String,
	name,
	value,
});
export const channelOption = (name: string, value: string) => ({
	type: Option.Channel,
	name,
	value,
});
