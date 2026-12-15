// Which text commands have a slash form, and what they look like: for help in Discord
// (src/docs/markup/discord.ts: /help shows slash syntax) and the website (src/docs/site/).
// No imports from the bot: the bot (src/bot/app.ts) fills in the slash forms and what it
// registers with Discord when it builds the framework (importing the bot from the DG
// renderer would be circular).

import { ownGet } from "../lib/safekeys";

type Node = {
	name?: string;
	description?: string;
	type?: number;
	required?: boolean;
	options?: Node[];
};
export type SlashOption = {
	name: string;
	description: string;
	required: boolean;
	type: number;
};

/** text command name (e.g. "ticket welcome") → its slash form (e.g. "/ticket welcome"), where one exists */
export const slashFormOfTextCommand: Map<string, string> = new Map();

type NodeList = { [name: string]: Node };
let registered: NodeList = {};
/** Called once by the bot (src/bot/app.ts) with what it registers with Discord. */
export function setRegisteredSlashCommands(commands: NodeList): void {
	registered = commands;
}
/** What the bot registers with Discord (for the website's slash command reference). */
export function registeredSlashCommands(): NodeList {
	return registered;
}

/** A slash command's description and (non-subcommand) options, e.g. findSlash("/set prefix"). */
export function findSlash(
	slashPath: string,
): { description: string; options: SlashOption[] } | undefined {
	// split always returns at least one part, so the default is never used
	const [top = "", ...rest] = slashPath.slice(1).split(" ");
	let node: Node | undefined = ownGet(registered, top);
	for (const part of rest) node = node?.options?.find((o) => o.name === part);
	if (!node) return undefined;
	const options = (node.options ?? []).filter(
		(o) => o.type !== 1 && o.type !== 2,
	) as SlashOption[];
	return { description: node.description ?? "", options };
}

/** A text command's slash form, its arguments matched to the slash command's options. */
export type SlashForm = {
	command: string;
	/** an argument the command has no option for is joined to the one before */
	args: { name?: string; value: string }[];
};

/**
 * "purge <message count> 5" (text form after the prefix) → `/purge` with `count` given
 * `<message count>` and the 5 joined to it, or undefined if the command has no slash form.
 * `tokens` splits the arguments (the website's text has markers for its placeholders),
 * `name` reads the command's name from the words (the default: lower case), and
 * `optionValue` an option's value from its argument.
 */
export function slashParts(
	textCommand: string,
	tokens: RegExp = /<[^>]*>|\[[^\]]*\]|\S+/g,
	name: (words: string) => string = (w) => w.toLowerCase(),
	optionValue: (argument: string) => string = (a) => a,
): SlashForm | undefined {
	const words = textCommand.trim().split(/\s+/);
	for (let n = words.length; n > 0; n--) {
		const slash = slashFormOfTextCommand.get(
			name(words.slice(0, n).join(" ")),
		);
		if (!slash) continue;
		const found = words.slice(n).join(" ").match(tokens) ?? [];
		const options = findSlash(slash)?.options ?? [];
		const args: SlashForm["args"] = [];
		found.forEach((tok, i) => {
			const opt = options[i];
			const last = args[args.length - 1];
			if (opt) args.push({ name: opt.name, value: optionValue(tok) });
			else if (last) last.value += " " + tok;
			else args.push({ value: tok });
		});
		return { command: slash, args };
	}
	return undefined;
}

/**
 * "purge <message count>" (text form after the prefix, arguments as <required> / [optional])
 * → "/purge count:<message count>", or undefined if the command has no slash form.
 */
export function slashFormOfPlain(textCommand: string): string | undefined {
	const f = slashParts(textCommand);
	return (
		f &&
		[
			f.command,
			...f.args.map((a) => (a.name ? a.name + ":" : "") + a.value),
		].join(" ")
	);
}

const RUNNER_PERMS: { [key: string]: string } = {
	manage_channels: "You need Manage Channels.",
	manage_server: "You need Manage Server.",
	manage_emoji: "You need Manage Emojis.",
	manage_messages_thischannel: "You need Manage Messages in the channel.",
	ban_members: "You need Ban Members.",
	dm_only: "Only works in DMs.",
	bot_owner: "Bot owner only.",
};
const BOT_PERMS: { [key: string]: string } = {
	manage_channels: "inter·punct needs Manage Channels.",
	manage_emoji: "inter·punct needs Manage Emojis.",
	manage_messages: "inter·punct needs Manage Messages.",
	ban_members: "inter·punct needs Ban Members.",
};
/** A command permission ({Perm|runner|manage_server}) in words. */
export function permissionText(kind: string, name: string): string {
	const t = ownGet(
		kind === "runner" ? RUNNER_PERMS : kind === "bot" ? BOT_PERMS : {},
		name,
	);
	if (!t) throw new Error("unknown permission " + kind + " " + name);
	return t;
}
