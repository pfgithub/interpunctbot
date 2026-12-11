import * as d from "discord-api-types/v10";
import type { SlashCommandOptionNameless } from "../SlashCommandManager";

const opt = {
	oneOf(
		description: string,
		choices: { [key: string]: string },
	): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return {
			type: d.ApplicationCommandOptionType.String,
			description,
			required: true,
			choices: Object.entries(choices).map(([value, key]) => ({
				name: key,
				value,
			})),
		};
	},
	channel(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 7, description, required: true };
	},
	string(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 3, description, required: true };
	},
	// boolean is not necessary, oneOf is better in almost every case.
	integer(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 4, description, required: true };
	},
	user(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 6, description, required: true };
	},
	role(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 8, description, required: true };
	},
	// TODO update when discord adds multiline support
	multiline(description: string): SlashCommandOptionNameless {
		if (description.length > 100) throw new Error("max 100 len desc");
		return { type: 3, description, required: true };
	},
	optional(scon: SlashCommandOptionNameless): SlashCommandOptionNameless {
		return { ...scon, required: false };
	},
};

export { opt };
