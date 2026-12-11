import Info from "../Info";
import * as Discord from "discord.js";
import { messages, safe } from "../../messages";

export const emojiMessages = {
	failure: "<:failure_2:508841130503438356>",
	success: "<:success_2:508840840416854026>",
	restrict_usage: (info: Info): string =>
		`Usage: \`${info.prefix}emoji restrict\`<:emoji:685668888842993833>\` Role\`
> Role can be a role name, id, or mention.
> **More Info**: <https://interpunct.info/emoji>`,
	could_not_find_emoji: (
		info: Info,
		emojiID: string,
	): string => safe`Could not find emoji with the ID ${emojiID}.
> **More Info**: <https://interpunct.info/emoji>`,
	role_does_not_exist: (
		info: Info,
		roleID: string,
	): string => safe`Could not find role with the ID ${roleID}.
> **More Info**: <https://interpunct.info/emoji>`,
	multiple_roles_found: (
		info: Info,
		roleName: string,
		roles: Discord.Role[],
	): string => safe`There are multiple roles named ${
		roleName.startsWith("@") ? roleName : `@${roleName}`
	}. Use the ID of the role you meant instead. <https://interpunct.info/role>
Found Roles:
${roles
	.map(
		(r) =>
			safe`- **ID**: ${r.id}, **Name**: ${`@${r.name}`}, **Color**: ${
				r.hexColor
			}\n`,
	)
	.join("")}> **More Info**: <https://interpunct.info/emoji>`,
	no_roles_found: (info: Info, roleName: string): string =>
		`No role could be found with the name ${
			roleName.startsWith("@") ? roleName : `@${roleName}`
		}. Try using the role ID instead: <https://interpunct.info/role>
> **More Info**: <https://interpunct.info/emoji>`,
	added_restriction: (
		info: Info,
		emoji: Discord.GuildEmoji,
		addedRole: Discord.Role,
		fullList: Discord.Role[],
	): string =>
		`Role ${messages.role(
			addedRole,
		)} added to restrictions for ${emoji.toString()}. This emoji can now only be used by members with any of these roles:
${fullList.map((role) => `- ${role.toString()}\n`).join("")}
> If this was a mistake, reset the restrictions for this emoji with \`${
			info.prefix
		}emoji unrestrict ${emoji.id}\``,
	removed_restriction: (
		info: Info,
		emoji: Discord.GuildEmoji,
		removedRole: Discord.Role,
		fullList: Discord.Role[],
	): string =>
		`Role ${removedRole.toString()} removed from restrictions for ${emoji.toString()}. This emoji can now only be used by members with any of these roles:
${fullList.map((role) => `- ${role.toString()}\n`).join("")}
> If this was a mistake, reset the restrictions for this emoji with \`${
			info.prefix
		}emoji unrestrict ${emoji.id}\``,
	removed_all_restrictions: (info: Info, emoji: Discord.GuildEmoji): string =>
		`Removed all restrictions for ${emoji.toString()}. Anyone can now use this emoji.`,
	inspect: (
		info: Info,
		emoji: Discord.GuildEmoji,
	): string => `**Emoji ${emoji.toString()}**:
${
	[...emoji.roles.cache.values()].length > 0
		? `This emoji can only be used by members with at least one of these roles:
${[...emoji.roles.cache.values()]
	.map((role) => `- ${role.toString()}\n`)
	.join("")}`
		: ""
}**Image**: ${emoji.url}`,
};
