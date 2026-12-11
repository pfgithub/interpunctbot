import Info from "../Info";
import * as Discord from "discord.js";
import { messages, safe } from "../../messages";

export const argumentsMessages = {
	channel_arg_not_provided: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The ${messages.nd(
		index,
	)} argument to this command must be a channel${purpose}. Mention a channel by typing # and selecting a channel, or use the channel ID.
> **Using Channels in Commands**: <https://interpunct.info/channel-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	emoji_arg_not_provided: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The ${messages.nd(
		index + 1,
	)} argument to this command must be an emoji${purpose}. Use an emoji by selecting it from the emoji menu, or use the emoji's id.
> **Using Emojis in Commands**: <https://interpunct.info/emoji-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	word_arg_not_provided: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The ${messages.nd(
		index + 1,
	)} argument to this command must be a word.${purpose}
> **Using Words in Commands**: <https://interpunct.info/word-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	words_arg_not_provided: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The last argument to this command must be the message${purpose}
> **Using in Commands**: <https://interpunct.info/words-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	role_arg_not_provided: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The last argument to this command must be the role name, @mention, or id${purpose}
> **Using Roles in Commands**: <https://interpunct.info/role-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	channel_not_found: (
		info: Info,
		channelID: string,
		index: number,
		commandhelp: string,
	): string => `The channel with the ID ${channelID} could not be found. Make sure the ${messages.nd(
		index + 1,
	)} argument to this command has a real channel on this server.
> **Using Channels in Commands**: <https://interpunct.info/channel-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	emoji_not_found: (
		info: Info,
		channelID: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The emoji with the ID ${channelID} could not be found. Make sure the ${messages.nd(
		index + 1,
	)} argument to this command has a real emoji on this server.
> **Using Emojis in Commands**: <https://interpunct.info/emoji-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	role_name_not_provided: (
		info: Info,
		roleID: string,
		index: number,
		commandhelp: string,
	): string => `The role in the last argument could not be found.
> **Using Roles in Commands**: <https://interpunct.info/role-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	multiple_roles_found: (
		rolename: string,
		matchingRoles: Discord.Role[],
	): string =>
		`There are ${
			matchingRoles.length
		} roles named ${safe`${rolename}`}. Either rename the others or use a Role ID.
> ${matchingRoles
			.map(
				(r) =>
					messages.role(r) +
					(matchingRoles.length <= 4 ? " (`" + r.id + "`)" : ""),
			)
			.join(", ")}`,
	multiple_roles_found_fuzzy: (
		rolename: string,
		matchingRoles: Discord.Role[],
	): string => `There are ${
		matchingRoles.length
	} roles with names similar to ${safe`${rolename}`}. Either be more specific or use a Role ID.
> ${matchingRoles
		.map(
			(r) =>
				messages.role(r) +
				(matchingRoles.length <= 4 ? " (`" + r.id + "`)" : ""),
		)
		.join(", ")}`,
	no_roles_found: (
		info: Info,
		rolename: string,
		index: number,
		commandhelp: string,
	): string => `I could not find any roles named ${safe`${rolename}`}. Check your spelling or directly copy and paste the name. If that doesn't work, use a Role ID.
> **Using Roles in Commands**: <https://interpunct.info/role-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
	role_this_should_never_happen: (): string => ``,

	num_arg_not_provided: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `The ${messages.nd(
		index + 1,
	)} argument to this command must be a number.${purpose}
> **Using Numbers in Commands**: <https://interpunct.info/number-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,

	num_is_nan: (
		info: Info,
		cmd: string,
		index: number,
		commandhelp: string,
		purpose: string,
	): string => `I could not find a number in the ${messages.nd(
		index + 1,
	)} argument to this command.${purpose}
> **Using Numbers in Commands**: <https://interpunct.info/number-arg>${
		commandhelp ? `\n${commandhelp}` : ""
	}`,
};
