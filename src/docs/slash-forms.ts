// Which text commands have a slash form, and what they look like: for help in Discord
// (src/docs/dg.ts: /help shows slash syntax) and the website (src/docs/sitegen.ts).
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

/**
 * "purge <message count>" (text form after the prefix, arguments as <required> / [optional])
 * → "/purge count:<message count>", or undefined if the command has no slash form.
 */
export function slashFormOfPlain(textCommand: string): string | undefined {
	const words = textCommand.trim().split(/\s+/);
	for (let n = words.length; n > 0; n--) {
		const slash = slashFormOfTextCommand.get(
			words.slice(0, n).join(" ").toLowerCase(),
		);
		if (!slash) continue;
		const rest = words.slice(n).join(" ");
		const tokens = rest.match(/<[^>]*>|\[[^\]]*\]|\S+/g) ?? [];
		const options = findSlash(slash)?.options ?? [];
		const parts = [slash];
		tokens.forEach((tok, i) => {
			const opt = options[i];
			if (opt) parts.push(opt.name + ":" + tok);
			else parts[parts.length - 1] += " " + tok;
		});
		return parts.join(" ");
	}
	return undefined;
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
