// The slash commands a user can run, from what the bot registers with Discord: each
// command or subcommand that isn't a group, with its words (["ticket", "panel"]). The menus
// (right-click) aren't commands.

import * as d from "discord-api-types/v10";
import type { SlashCommandList } from "../bot/slash-commands";

export type SlashLeaf = {
	/** ["ticket", "panel"] for /ticket panel */
	words: readonly string[];
	description: string;
	options: readonly d.APIApplicationCommandBasicOption[];
};

const isSubcommandOrGroup = (
	o: d.APIApplicationCommandOption,
): o is
	| d.APIApplicationCommandSubcommandOption
	| d.APIApplicationCommandSubcommandGroupOption =>
	o.type === d.ApplicationCommandOptionType.Subcommand ||
	o.type === d.ApplicationCommandOptionType.SubcommandGroup;

/** Every runnable slash command, in registration order. */
export function slashLeaves(registered: SlashCommandList): SlashLeaf[] {
	const leaves: SlashLeaf[] = [];
	const walk = (
		words: readonly string[],
		description: string,
		options: readonly d.APIApplicationCommandOption[],
	) => {
		const subs = options.filter(isSubcommandOrGroup);
		if (!subs.length) {
			leaves.push({
				words,
				description,
				options: options as d.APIApplicationCommandBasicOption[],
			});
			return;
		}
		for (const s of subs)
			walk([...words, s.name], s.description, s.options ?? []);
	};
	for (const [name, cmd] of Object.entries(registered))
		if (
			cmd.type === undefined ||
			cmd.type === d.ApplicationCommandType.ChatInput
		)
			walk([name], cmd.description, cmd.options ?? []);
	return leaves;
}
