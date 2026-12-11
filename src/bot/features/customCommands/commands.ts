// /command and the text commands that manage custom commands and quote lists: command add
// and remove, lists list, lists add and edit. Adding and removing need Manage Server or the
// bot manager role; listing doesn't.

import { isPrototypeKey, ownGet } from "../../../safekeys";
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
import { customCommands, setCustomCommands } from "./storage";
import { listTexts } from "./texts";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

/** requires.guild */
const guildOf = (ctx: Ctx) => ctx.guild!;

const builtIn =
	"That command is already built into interpunct bot. Pick a different name.";

const success = (text: string) => reply(raw(text), { tone: "success" });

/**
 * Info.tag: docs markup (`{Command|…}` shown as the slash or the text form) with the
 * values escaped for it. A value's `\`, `{`, `|` or `}` becomes a literal `\$1`, as it
 * always has.
 */
function tagged(ctx: Ctx) {
	return async (
		strings: TemplateStringsArray,
		...values: string[]
	): Promise<string> => {
		const dg = strings.reduce(
			(out, s, i) =>
				out +
				s +
				(i < values.length
					? values[i].replace(/[\\{|}]/g, "\\$1")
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
		usage: "command add {Required|commandname} {Required|text...}",
		description: "add a custom command",
		examples: [],
	},
	args: {
		name: arg.backtick({ description: "Command name" }),
		message: arg.words({
			description: "What to say when the command is used",
		}),
	},
	requires: manageBot,
	async run(ctx, { name, message }) {
		const guildId = guildOf(ctx).id;
		const cmdname = name.toLowerCase();
		const lists = await customCommands(guildId);
		if (ownGet(lists, cmdname) !== undefined)
			return fail(
				raw(
					await tagged(
						ctx,
					)`That command already exists. Remove it with {Command|command remove ${name}}`,
				),
			);
		if (isPrototypeKey(cmdname))
			return fail(raw("That name is reserved. Pick a different name."));
		if (ctx.docs.commandPath(cmdname) !== undefined)
			return fail(raw(builtIn));
		lists[cmdname] = { type: "command", text: message.trim() };
		await setCustomCommands(guildId, lists);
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
		usage: "command remove {Required|command name}",
		description: "Remove a command",
		examples: [
			{
				in: "command remove motivation",
				out: "{Emoji|success} Command removed",
			},
		],
	},
	args: { name: arg.words({ description: "Command name" }) },
	requires: manageBot,
	async run(ctx, { name }) {
		const guild = guildOf(ctx);
		const typed = name.trim();
		const lists = await customCommands(guild.id);
		// names are stored lower case (an exact match first, for any stored otherwise)
		const listName =
			ownGet(lists, typed) === undefined ? typed.toLowerCase() : typed;
		if (ownGet(lists, listName) === undefined)
			return fail(
				raw(
					listTexts.removeListThatDoesNotExist(
						await guild.settings.getPrefix(),
						typed,
					),
				),
			);
		delete lists[listName];
		await setCustomCommands(guild.id, lists);
		return success(listTexts.removeListSuccessful(listName));
	},
});

const listCommands = command({
	name: "lists list",
	text: { aliases: ["list lists", "command list"] },
	slash: { name: "command list" },
	docs: {
		path: "/help/customcommands/quotes/list",
		usage: "lists list",
		description: "list all quote lists on the server",
		examples: [
			{
				in: "list lists",
				out: "{Atmention|you}, {Bold|Lists}:\n{Blockquote|motivation: {Link|https://pastebin.com/NFuKYjUN}}",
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

	const lists = await customCommands(guild.id);
	if ((ownGet(lists, listName) !== undefined) === (mode === "add"))
		return fail(
			raw(
				mode === "add"
					? listTexts.listAlreadyExists(prefix, listName, pastebinUrl)
					: listTexts.listDoesNotExist(listName, pastebinUrl),
			),
		);
	const id = pastebinId(pastebinUrl);
	if (!id) return fail(raw(listTexts.invalidPastebinUrl(prefix, listName)));

	lists[listName] = { type: "list", pastebin: id };
	await setCustomCommands(guild.id, lists);
	return success(
		mode === "add"
			? listTexts.addSuccessful(prefix, listName, id)
			: listTexts.editSuccessful(prefix, listName, id),
	);
}

const listArg = () =>
	arg.optional(
		arg.words({ description: "The list's name and its pastebin link" }),
	);

const listsAdd = command({
	name: "lists add",
	slash: false,
	docs: {
		path: "/help/customcommands/quotes/add",
		usage: "lists add {Required|listname} {Required|https://pastebin.com/url}",
		description: "Add custom command list.",
		extendedDescription: `Example list: {Link|https://pastebin.com/NFuKYjUN}

Each quote should be separated by two lines (quote, blank line, quote). If you want to attribute the quote, put a -. For example: "Mathematics is written for mathematicians." - Nicolaus Copernicus`,
		examples: [
			{
				in: "lists add motivation {Link|https://pastebin.com/NFuKYjUN}",
				out: "{Atmention|you}, {Emoji|success} Added list motivation with pastebin URL {Link|https://pastebin.com/NFuKYjUN}\nTry it out with {Command|motivation}",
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
		usage: "lists edit {Required|listname} {Required|https://pastebin.com/url}",
		description: "Edit custom command list.",
		extendedDescription:
			"Example list: {Link|https://pastebin.com/NFuKYjUN}",
		examples: [
			{
				in: "lists edit motivation {Link|https://pastebin.com/NFuKYjUN}",
				out: "{Atmention|you}, {Emoji|success} Updated list motivation with new pastebin URL {Link|https://pastebin.com/NFuKYjUN}\nTry it out with {Command|motivation}",
			},
		],
	},
	args: { list: listArg() },
	requires: manageBot,
	run: (ctx, { list }) => addOrEditList(ctx, "edit", list ?? ""),
});

export const commands = [add, remove, listCommands, listsAdd, listsEdit];
