// Slash command mentions: Discord shows `</name sub:id>` as the command, clickable, and a
// click puts it in the user's message box. The id is the top-level command's id, which
// Discord gives each application's registration (the development and production bots'
// differ), so each bot process learns them at startup from the registered commands
// (src/bot/slash-sync.ts). Without an id a mention is the command in code style.
//
// No imports from the bot: the docs helpers (src/bot/framework/docs/helpers.ts) and the framework's markup
// both use it.

import { ApplicationCommandType } from "discord-api-types/v10";
import { MINUTE } from "../../lib/time-units";

/** top-level command name → its id, for this application */
const ids = new Map<string, string>();
let refresh: (() => Promise<void>) | undefined;
let lastRefresh = 0;
/** at most one refresh for a missing id per this long */
const REFRESH_EVERY_MS = 5 * MINUTE;

/** a command path: up to three words, with or without the leading `/` */
const PATH = /^\/?([a-z0-9_-]+(?: [a-z0-9_-]+){0,2})$/;

/** A command path ("ticket welcome", "/purge") as its words, or undefined if it isn't one. */
export function slashPathWords(path: string): string[] | undefined {
	return PATH.exec(path.trim())?.[1]!.split(" ");
}

/**
 * The application's registered commands (from Discord's list or the registration sync).
 * Only chat input commands have mentions: message commands are left out.
 */
export function setCommandIds(
	commands: readonly {
		name: string;
		id: string;
		type?: ApplicationCommandType;
	}[],
): void {
	ids.clear();
	for (const c of commands)
		if (c.type === undefined || c.type === ApplicationCommandType.ChatInput)
			ids.set(c.name, c.id);
}

/**
 * How to fetch the ids again when one is missing (a process that read the list while
 * another was still registering a new command). `fn` logs its own failures and never
 * rejects.
 */
export function setCommandIdRefresh(
	fn: () => Promise<void>,
	now: number,
): void {
	refresh = fn;
	lastRefresh = now;
}

/** The registered id of a top-level command, if this process knows it. */
export function commandId(name: string, now = Date.now()): string | undefined {
	const id = ids.get(name);
	if (id === undefined && refresh && now - lastRefresh > REFRESH_EVERY_MS) {
		lastRefresh = now;
		// the reply that asked falls back to code style; later ones get the mention
		void refresh();
	}
	return id;
}

/**
 * Markdown for a slash command: `</ticket welcome:123>` when its id is known, else
 * `` `/ticket welcome` ``. Throws for a path that isn't a command's words.
 */
export function slashMentionMarkdown(path: string): string {
	return (
		knownSlashMention(path) ?? "`/" + slashPathWords(path)!.join(" ") + "`"
	);
}

/**
 * Markdown for a slash command's mention, `</ticket welcome:123>`, or undefined while this
 * process doesn't know its id. Throws for a path that isn't a command's words.
 */
export function knownSlashMention(path: string): string | undefined {
	const words = slashPathWords(path);
	if (!words) throw new Error(`not a slash command path: ${path}`);
	const id = commandId(words[0]!);
	return id === undefined ? undefined : `</${words.join(" ")}:${id}>`;
}
