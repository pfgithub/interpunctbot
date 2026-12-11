import * as Discord from "discord.js";
import { argumentsMessages } from "./src/messages/arguments";
import { emojiMessages } from "./src/messages/emoji";
import { failureMessages } from "./src/messages/failure";
import { settingsMessages } from "./src/messages/settings";
import { loggingMessages } from "./src/messages/logging";
import { speedrunMessages } from "./src/messages/speedrun";
import { funMessages } from "./src/messages/fun";
import { listsMessages } from "./src/messages/lists";
import { channelsMessages } from "./src/messages/channels";

export function raw(string: TemplateStringsArray | string): { __raw: string } {
	return { __raw: `${string.toString()}` };
}

export function templateGenerator<InType>(
	helper: (str: InType) => string,
): (
	strings: TemplateStringsArray | InType,
	...values: (InType | string | { __raw: string })[]
) => string {
	type ValueArrayType = (InType | string | { __raw: string })[];
	return (
		strings: TemplateStringsArray | InType,
		...values: ValueArrayType
	): string => {
		if (!(strings as TemplateStringsArray).raw && !Array.isArray(strings)) {
			return helper(strings as InType);
		}
		const result: ValueArrayType = [];
		(strings as TemplateStringsArray).forEach((str, i) => {
			result.push(raw(str), values[i] || "");
		});
		return result
			.map((el) =>
				typeof (el as { __raw: string }).__raw === "string"
					? (el as { __raw: string }).__raw
					: helper(el as InType),
			)
			.join("");
	};
}

/// joins a list in english
/// eg One / One or Two / One, Two, or Three / One, Two, Three, or Four
/// joiner is 'and' or 'or'
function humanizelist(
	items: readonly string[],
	joiner: string,
	empty = "*Empty list oops*",
): string {
	if (items.length === 0) return empty;
	if (items.length === 1) return items[0];
	if (items.length === 2) return items.join(" " + joiner + " ");
	return items
		.map((a, i): string => (i === items.length - 1 ? joiner + " " : "") + a)
		.join(", ");
}

export const orlist = (items: readonly string[], empty?: string): string =>
	humanizelist(items, "or", empty);
export const andlist = (items: readonly string[], empty?: string): string =>
	humanizelist(items, "and", empty);
const plural = (text: any[] | number): string =>
	(typeof text === "number" ? text : text.length) === 1 ? "" : "s";

export const safe = templateGenerator((str: string) =>
	str
		// oh that's funny
		// this is incorrect
		// it should be `<|>|\[|\]|"|` not `<|>|\[|\]"|`
		.replace(/(\*|_|`|~|\\|<|>|\[|\]"|'|\(|\)|:)/g, "\\$1")
		.replace(/everyone/g, "every\u200bone")
		.replace(/here/g, "he\u200bre"),
);

export const messages = {
	role: (role: Discord.Role): string => {
		if (
			role.mentionable ||
			role.guild.members.me!.permissions.has("MentionEveryone")
		)
			return safe`${`@${role.name}`}`;
		return role.toString();
	},
	nd: (number: number): string =>
		number +
		(number > 10 && number < 20 // 12th, 13th, 14th
			? "th"
			: `${number}`.endsWith("1") // 1st, 21st
				? "st"
				: `${number}`.endsWith("2") // 2nd, 52nd
					? "nd"
					: `${number}`.endsWith("3") // 3rd, 23rd
						? "rd"
						: "th"),
	arguments: argumentsMessages,
	emoji: emojiMessages,
	failure: failureMessages,
	settings: settingsMessages,
	logging: loggingMessages,
	speedrun: speedrunMessages,
	fun: funMessages,
	lists: listsMessages,
	channels: channelsMessages,
};

export { plural };
