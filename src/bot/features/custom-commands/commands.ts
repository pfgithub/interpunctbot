// The text commands that manage quote lists and panel commands: command remove, lists list,
// lists add and edit. Saved replies are managed in /command (panel.ts): `command add` says
// so, and so does `command remove` on a saved reply. Adding and removing need Manage
// Server; listing doesn't.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import {
	arg,
	callMarkdown,
	code,
	command,
	escapeNoPings,
	fail,
	moved,
	raw,
	reply,
	type Command,
	type GuildCtx,
	type MovedTo,
	manageServer,
	typedCommand,
} from "../../framework";
import { savedRepliesCommand } from "./panel";
import { loadCustomCommands, updateCustomCommands } from "./storage";
import { listTexts } from "./texts";

const builtIn =
	"That command is already built into interpunct bot. Pick a different name.";

const success = (text: string) => reply(raw(text), { tone: "success" });

const REPLIES_IN_THE_PANEL: MovedTo = async (ctx) =>
	`Saved replies are added and changed in one place now: ${await callMarkdown(ctx, savedRepliesCommand)}, then **Add a reply**, or **Edit** on a reply (an empty text deletes it).`;

/** What `command remove` and `lists edit` say about a saved reply: it's changed in /command. */
async function isSavedReply(ctx: GuildCtx, name: string): Promise<string> {
	const typed = typedCommand(await ctx.guild.settings.loadPrefix(), name);
	return `${code(typed).markdown} is a saved reply: ${await REPLIES_IN_THE_PANEL(ctx)}`;
}

// saved replies are added in /command (panel.ts)
const add = moved("command add", REPLIES_IN_THE_PANEL);

const remove: Command = command({
	name: "command remove",
	slash: false,
	text: { aliases: ["lists remove", "list remove"] },
	docs: {
		path: "/help/customcommands/quotes/remove",
		description:
			"Remove a quote list or a panel's command (saved replies are deleted in {Command|command}).",
		extendedDescription:
			"The text form also works as {Command|lists remove} and {Command|list remove}.",
		examples: [
			{
				in: "command remove faq",
				out: "{Emoji|success} List faq removed.",
			},
		],
	},
	args: {
		name: arg.words({ description: "The command or list to remove" }),
	},
	requires: manageServer,
	async run(ctx, { name }) {
		const guild = ctx.guild;
		const typed = name.trim();
		const removed = await updateCustomCommands(guild.id, (lists) => {
			// names are stored lower case (an exact match first, for any stored otherwise)
			const listName =
				ownGet(lists, typed) === undefined
					? typed.toLowerCase()
					: typed;
			const found = ownGet(lists, listName);
			if (found === undefined) return undefined;
			// a saved reply is deleted in the panel; quote lists and panels still here
			if (found.type === "reply") return { reply: listName };
			delete lists[listName];
			return listName;
		});
		if (typeof removed === "object")
			return reply(raw(await isSavedReply(ctx, removed.reply)));
		if (removed === undefined)
			return fail(
				raw(
					listTexts.noCommandToRemove(
						typed,
						await callMarkdown(ctx, listCommands),
					),
				),
			);
		return success(listTexts.removed(removed));
	},
});

const listCommands: Command = command({
	name: "lists list",
	text: { aliases: ["list lists", "command list"] },
	slash: false,
	docs: {
		path: "/help/customcommands/quotes/list",
		description: "Show the server's custom commands and quote lists.",
		extendedDescription:
			"Commands show the start of their text; lists show their pastebin link. Anyone can use it.",
		examples: [
			{
				in: "lists list",
				out: "{Bold|Lists}:\n{Blockquote|maths: {Link|https://pastebin.com/AbCd1234}}",
			},
		],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		return reply(
			raw(
				listTexts.allCommands(
					await loadCustomCommands(ctx.guild.id),
					await callMarkdown(ctx, listsAdd),
				),
			),
		);
	},
});

/** A paste's id on pastebin.com: eight letters or digits. */
const PASTE_ID = /^[A-Za-z0-9]{8}$/;

/**
 * The paste's id from a pastebin.com link (`pastebin.com/<id>` or `/raw/<id>`, with or
 * without https:// and Discord's <>), or a bare id; undefined for anything else.
 */
function pasteIdOf(typed: string): string | undefined {
	const text = typed.trim().replace(/^<(.*)>$/, "$1");
	if (PASTE_ID.test(text)) return text;
	const url = URL.parse(
		/^https?:\/\//i.test(text) ? text : "https://" + text,
	);
	if (
		url?.hostname !== "pastebin.com" &&
		url?.hostname !== "www.pastebin.com"
	)
		return undefined;
	const id = /^\/(?:raw\/)?([^/]+)\/?$/.exec(url.pathname)?.[1];
	return id !== undefined && PASTE_ID.test(id) ? id : undefined;
}

/** lists add / lists edit: `<name> <pastebin link>`, both read from the rest of the message. */
async function addOrEditList(
	ctx: GuildCtx,
	mode: "add" | "edit",
	argText: string,
) {
	const guild = ctx.guild;
	const prefix = await guild.settings.loadPrefix();
	const [first, ...rest] = argText.split(" ");
	const pastebinUrl = rest.join(" ").trim();
	const addCall = (list: string) => callMarkdown(ctx, listsAdd, { list });
	if (!first)
		return fail(
			raw(
				listTexts.noName(
					await addCall("listname pastebin.com/NFuKYjUN"),
				),
			),
		);
	if (escapeNoPings(first) !== first)
		return fail(raw("List name must be safe"));
	const listName = first.toLowerCase();
	if (isPrototypeKey(listName))
		return fail(raw("That name is reserved. Pick a different name."));
	if (mode === "add" && ctx.docs.commandPath(listName) !== undefined)
		return fail(raw(builtIn));

	const id = pasteIdOf(pastebinUrl);
	const outcome = await updateCustomCommands(guild.id, (lists) => {
		const found = ownGet(lists, listName);
		if (mode === "add" && found) return "exists";
		if (mode === "edit" && !found) return "missing";
		// a saved reply is changed in the panel, as command remove says
		if (found?.type === "reply") return "saved reply";
		if (!id) return "invalid url";
		lists[listName] = { type: "quotes", pasteId: id };
		return "stored";
	});
	if (outcome === "exists")
		return fail(
			raw(
				listTexts.nameTaken(listName, {
					edit: await callMarkdown(ctx, listsEdit, {
						list: `${listName} ${pastebinUrl}`,
					}),
					remove: await callMarkdown(ctx, remove, { name: listName }),
				}),
			),
		);
	if (outcome === "saved reply")
		return fail(raw(await isSavedReply(ctx, listName)));
	if (outcome === "missing")
		return fail(
			raw(
				listTexts.noListToEdit(
					listName,
					await addCall(`${listName} ${pastebinUrl}`),
				),
			),
		);
	if (outcome === "invalid url" || !id)
		return fail(
			raw(
				listTexts.notAPasteLink(
					await addCall(`${listName} https://pastebin.com/NFuKYjUN`),
				),
			),
		);
	// the list is a custom command: typed after the prefix, never a slash command
	const typed = code(typedCommand(prefix, listName)).markdown;
	return success(
		mode === "add"
			? listTexts.added(listName, id, typed)
			: listTexts.edited(listName, id, typed),
	);
}

const listArg = () =>
	arg.optional(
		arg.words({
			description:
				"The list's name (one word), then the paste's link, like https://pastebin.com/NFuKYjUN",
		}),
	);

const listsAdd: Command = command({
	name: "lists add",
	slash: false,
	docs: {
		args: { list: { label: ["name", "pastebin link"], optional: false } },
		path: "/help/customcommands/quotes/add",
		description: "Add a quote list command from a pastebin link.",
		extendedDescription:
			"Separate quotes with a blank line; end a quote with \" - \" and a name to credit it. The list name can't contain markdown characters or be one of {Interpunct}'s commands. See {LinkDocs|/help/customcommands/quotes} for how members use the list.",
		examples: [
			{
				in: "lists add maths https://pastebin.com/AbCd1234",
				out: "{Emoji|success} Added list maths with pastebin URL {Link|https://pastebin.com/AbCd1234}\nTry it out with {Code|ip!maths}",
			},
			{
				in: "lists add other notaurl",
				out: "{Emoji|failure} A valid pastebin URL is required as the second argument to this command. For example: {Code|ip!lists add other https://pastebin.com/NFuKYjUN}.",
			},
		],
	},
	args: { list: listArg() },
	requires: manageServer,
	run: (ctx, { list }) => addOrEditList(ctx, "add", list ?? ""),
});

const listsEdit: Command = command({
	name: "lists edit",
	slash: false,
	docs: {
		args: { list: { label: ["name", "pastebin link"], optional: false } },
		path: "/help/customcommands/quotes/edit",
		description:
			"Point an existing quote list at a different pastebin link.",
		extendedDescription:
			"Edits to the paste itself need no command: {Interpunct} downloads it each time.",
		examples: [
			{
				in: "lists edit maths https://pastebin.com/ZzZz9999",
				out: "{Emoji|success} Updated list maths with new pastebin URL {Link|https://pastebin.com/ZzZz9999}\nTry it out with {Code|ip!maths}",
			},
		],
	},
	args: { list: listArg() },
	requires: manageServer,
	run: (ctx, { list }) => addOrEditList(ctx, "edit", list ?? ""),
});

export const commands = [add, remove, listCommands, listsAdd, listsEdit];
