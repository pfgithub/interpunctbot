// /command and the text commands that manage custom commands and quote lists: command add
// and remove, lists list, lists add and edit. Adding and removing need Manage Server or the
// bot manager role; listing doesn't.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import {
	arg,
	command,
	escapeLikeOldRouter,
	fail,
	raw,
	reply,
	type Ctx,
	type Requires,
} from "../../framework";
import { customCommands, updateCustomCommands } from "./storage";
import { listTexts } from "./texts";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

/** requires.guild */
const guildOf = (ctx: Ctx) => ctx.guild!;

const builtIn =
	"That command is already built into interpunct bot. Pick a different name.";

const success = (text: string) => reply(raw(text), { tone: "success" });

/**
 * Docs markup (`{Command|…}` shown as the slash or the text form) with the values
 * escaped for it.
 */
export function tagged(ctx: Ctx) {
	return async (
		strings: TemplateStringsArray,
		...values: string[]
	): Promise<string> => {
		const dg = strings.reduce(
			(out, s, i) =>
				out +
				s +
				(i < values.length
					? values[i]!.replace(/[\\{|}]/g, "\\$&")
					: ""),
			"",
		);
		return ctx.docs.toDiscord(dg, {
			slash: ctx.surface !== "text",
			prefix: await guildOf(ctx).settings.getPrefix(),
		});
	};
}

const add = command({
	name: "command add",
	docs: {
		path: "/help/customcommands/add",
		usage: "command add {Required|name} {Required|text}",
		description: "Add a custom command that replies with your text.",
		extendedDescription: `Anyone can then use it as a text command with the server's prefix; it replies only when used with nothing after its name. Names aren't case sensitive and can't be one of {Interpunct}'s commands. In the text form, put a name with spaces in backticks. Mentions in the text don't ping.

{Heading|Common problems}
- "That command already exists" → remove it with {Command|command remove} first; there's no edit.`,
		examples: [
			{
				in: "command add rules Be nice. No spam.",
				out: "{Emoji|success} Command added. Try it with {Code|ip!rules}",
			},
			{
				in: "command add test hi",
				out: "{Emoji|failure} That command is already built into interpunct bot. Pick a different name.",
			},
		],
	},
	args: {
		name: arg.backtick({
			description: "The command's name, typed after the prefix",
		}),
		message: arg.words({ description: "What the command replies" }),
	},
	requires: manageBot,
	async run(ctx, { name, message }) {
		const guildId = guildOf(ctx).id;
		const cmdname = name.toLowerCase();
		const outcome = await updateCustomCommands(guildId, (lists) => {
			if (ownGet(lists, cmdname) !== undefined) return "exists";
			if (isPrototypeKey(cmdname)) return "reserved";
			if (ctx.docs.commandPath(cmdname) !== undefined) return "built in";
			lists[cmdname] = { type: "command", text: message.trim() };
			return "added";
		});
		if (outcome === "exists")
			return fail(
				raw(
					await tagged(
						ctx,
					)`That command already exists. Remove it with {Command|command remove ${name}}`,
				),
			);
		if (outcome === "reserved")
			return fail(raw("That name is reserved. Pick a different name."));
		if (outcome === "built in") return fail(raw(builtIn));
		return success(
			await tagged(ctx)`Command added. Try it with {Command|${cmdname}}`,
		);
	},
});

const remove = command({
	name: "command remove",
	text: { aliases: ["lists remove", "list remove"] },
	docs: {
		path: "/help/customcommands/quotes/remove",
		usage: "command remove {Required|name}",
		description: "Remove a custom command or quote list.",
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
	requires: manageBot,
	async run(ctx, { name }) {
		const guild = guildOf(ctx);
		const typed = name.trim();
		const removed = await updateCustomCommands(guild.id, (lists) => {
			// names are stored lower case (an exact match first, for any stored otherwise)
			const listName =
				ownGet(lists, typed) === undefined
					? typed.toLowerCase()
					: typed;
			if (ownGet(lists, listName) === undefined) return undefined;
			delete lists[listName];
			return listName;
		});
		if (removed === undefined)
			return fail(
				raw(
					listTexts.removeListThatDoesNotExist(
						await guild.settings.getPrefix(),
						typed,
					),
				),
			);
		return success(listTexts.removeListSuccessful(removed));
	},
});

const listCommands = command({
	name: "lists list",
	text: { aliases: ["list lists", "command list"] },
	slash: { name: "command list" },
	docs: {
		path: "/help/customcommands/quotes/list",
		usage: "lists list",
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
	async run(ctx) {
		if (!ctx.guild) return fail(raw(listTexts.cannotBeUsedInPms));
		return reply(
			raw(
				listTexts.listLists(
					await customCommands(ctx.guild.id),
					await tagged(ctx)`{Command|lists add}`,
				),
			),
		);
	},
});

/** The paste's id: the last eight letters or digits in a row (in a link or on their own). */
function pastebinId(url: string): string | undefined {
	return /^.*([A-Za-z0-9]{8})/.exec(url)?.[1];
}

/** lists add / lists edit: `<name> <pastebin link>`, both read from the rest of the message. */
async function addOrEditList(ctx: Ctx, mode: "add" | "edit", argText: string) {
	const guild = guildOf(ctx);
	const prefix = await guild.settings.getPrefix();
	const [first, ...rest] = argText.split(" ");
	const pastebinUrl = rest.join(" ").trim();
	if (!first) return fail(raw(listTexts.noListNameProvided(prefix)));
	if (escapeLikeOldRouter(first) !== first)
		return fail(raw("List name must be safe"));
	const listName = first.toLowerCase();
	if (isPrototypeKey(listName))
		return fail(raw("That name is reserved. Pick a different name."));
	if (mode === "add" && ctx.docs.commandPath(listName) !== undefined)
		return fail(raw(builtIn));

	const id = pastebinId(pastebinUrl);
	const outcome = await updateCustomCommands(guild.id, (lists) => {
		if ((ownGet(lists, listName) !== undefined) === (mode === "add"))
			return mode === "add" ? "exists" : "missing";
		if (!id) return "invalid url";
		lists[listName] = { type: "list", pastebin: id };
		return "stored";
	});
	if (outcome === "exists")
		return fail(
			raw(listTexts.listAlreadyExists(prefix, listName, pastebinUrl)),
		);
	if (outcome === "missing")
		return fail(raw(listTexts.listDoesNotExist(listName, pastebinUrl)));
	if (outcome === "invalid url" || !id)
		return fail(raw(listTexts.invalidPastebinUrl(prefix, listName)));
	return success(
		mode === "add"
			? listTexts.addSuccessful(prefix, listName, id)
			: listTexts.editSuccessful(prefix, listName, id),
	);
}

const listArg = () =>
	arg.optional(
		arg.words({
			description:
				"The list's name (one word), then the paste's link, like https://pastebin.com/NFuKYjUN",
		}),
	);

const listsAdd = command({
	name: "lists add",
	slash: false,
	docs: {
		path: "/help/customcommands/quotes/add",
		usage: "lists add {Required|name} {Required|pastebin link}",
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
	requires: manageBot,
	run: (ctx, { list }) => addOrEditList(ctx, "add", list ?? ""),
});

const listsEdit = command({
	name: "lists edit",
	slash: false,
	docs: {
		path: "/help/customcommands/quotes/edit",
		usage: "lists edit {Required|name} {Required|pastebin link}",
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
	requires: manageBot,
	run: (ctx, { list }) => addOrEditList(ctx, "edit", list ?? ""),
});

export const commands = [add, remove, listCommands, listsAdd, listsEdit];
