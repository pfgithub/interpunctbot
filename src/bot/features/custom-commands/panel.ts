// `/command`: a private panel of the server's custom commands, each with an Edit button:
// - a saved reply shows the start of its text; Edit opens a form with its name and its text
//   (several lines, or a design code), and an empty text deletes it;
// - a quote list shows its paste on pastebin.com; Edit opens a form with its name and the
//   paste's link, and an empty link deletes it;
// - a panel's command (made before /panel, which posts a saved role-button message) shows
//   the message it posts; Edit renames it, and an empty name deletes it.
// Add a reply and Add a quote list open the same forms, empty.

import { openSettings } from "../settings";
import {
	inlineCode,
	areaHeader,
	type SettingsArea,
	boxValue,
	button,
	callOf,
	command,
	type Command,
	container,
	type Design,
	designHint,
	element,
	fitsLimits,
	type GuildCtx,
	type InServer,
	type Input,
	type Modal,
	labelled,
	layout,
	manageServer,
	MAX_MODAL_TEXT,
	modal,
	modalText,
	raw,
	type Response,
	row,
	section,
	storedDesign,
	textBlock,
	textInput,
	typedCommand,
	warning,
	type Ctx,
	type Catalog,
} from "../../framework";
import { saveCommand, saveReply, whyNot, type Saved } from "./save-reply";
import { pasteIdOf } from "./quote-lists";
import { loadCustomCommands } from "./storage";
import { ownGet } from "../../../lib/safekeys";
import { optional } from "../../../lib/optional";
import { plural, truncate } from "../../../lib/text";

type Reply = { name: string; type: "reply"; text: string; design?: Design };
/** `pasteId` and `panelName`: none in a state stored before the panel showed them */
type Entry =
	| Reply
	| { name: string; type: "quotes"; pasteId?: string }
	| { name: string; type: "panel"; panelName?: string };

type State = {
	prefix: string;
	entries: Entry[];
};

type Msg =
	| { t: "add" }
	| { t: "addList" }
	| { t: "edit"; i: number }
	| { t: "settings" };

/** A message holds at most 40 components: the replies past these are listed by name. */
const SHOWN = 15;
/** How many names a line of other replies (or of quote lists and panels) lists. */
const NAMES_MAX = 20;

async function load(ctx: GuildCtx): Promise<State> {
	const guild = ctx.guild;
	const all = await loadCustomCommands(guild.id);
	const entries = Object.entries(all)
		.map(([name, c]): Entry => {
			if (c.type === "quotes")
				return { name, type: "quotes", pasteId: c.pasteId };
			if (c.type === "panel")
				return { name, type: "panel", panelName: c.panelName };
			const design = storedDesign(c.design);
			return {
				name,
				type: "reply",
				text: c.text,
				...(design ? { design } : {}),
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
	return { prefix: await guild.settings.loadPrefix(), entries };
}

/** The commands as members type them, the first NAMES_MAX of them, then how many more. */
function namesText(prefix: string, entries: Entry[]): string {
	const names = entries
		.slice(0, NAMES_MAX)
		.map((e) => inlineCode(typedCommand(prefix, e.name)));
	const more = entries.length - names.length;
	if (more > 0) names.push(`${more} more`);
	return names.join(", ");
}

/** The start of a reply, as a quote. */
function preview(text: string): string {
	const lines = text.split("\n").slice(0, 4);
	const joined = lines.join("\n");
	const short = truncate(joined, 300);
	const more = text.length > short.length ? "\n> …" : "";
	return (
		short
			.split("\n")
			.map((l) => "> " + l)
			.join("\n") + more
	);
}

/** An entry's card: its name as members type it, then what it posts. */
function entryText(prefix: string, e: Entry): string {
	const name = `**${inlineCode(typedCommand(prefix, e.name))}**`;
	switch (e.type) {
		case "reply":
			return `${name}${e.design ? " ✨" : ""}\n${preview(e.text)}`;
		case "quotes":
			return `${name} 📜 a quote list\n-# A random quote from ${e.pasteId ? `<https://pastebin.com/${e.pasteId}>` : "pastebin.com"}`;
		case "panel":
			return `${name} 🔘 a saved panel\n-# Posts the role buttons${e.panelName ? ` saved as ${inlineCode(e.panelName)}` : ""}.`;
	}
}

function render(state: State, ctx: Ctx) {
	const entries = state.entries.map((e, i) => ({ e, i }));
	const firstReply = state.entries.find((e) => e.type === "reply");
	const about = `Anyone can type one after the prefix, like ${inlineCode(typedCommand(state.prefix, firstReply?.name ?? "rules"))}. To answer someone, reply to their message with it, or open the menu on their message: Apps → interpunct → Answer with a saved reply.`;
	const hiddenText = (hidden: { e: Entry }[]) =>
		hidden.length
			? `-# And ${namesText(
					state.prefix,
					hidden.map(({ e }) => e),
				)}.`
			: undefined;
	const panel = (count: number) => {
		const shown = entries.slice(0, count);
		const hidden = hiddenText(entries.slice(count));
		return layout<Msg>([
			...areaHeader<Msg>(ctx.t, repliesArea, { t: "settings" }, about),
			container<Msg>({}, [
				...(entries.length
					? shown.map(({ e, i }) =>
							section<Msg>(
								[raw(entryText(state.prefix, e))],
								button({ label: "Edit", on: { t: "edit", i } }),
							),
						)
					: [
							textBlock(
								raw(
									"-# None yet. Add one here, or save a good answer from its message: Apps → interpunct → Save as a saved reply.",
								),
							),
						]),
				...(hidden ? [textBlock(raw(hidden))] : []),
			]),
			row<Msg>(
				button({
					label: "Add a reply",
					emoji: "➕",
					style: "primary",
					on: { t: "add" },
				}),
				button({
					label: "Add a quote list",
					emoji: "📜",
					on: { t: "addList" },
				}),
			),
		]);
	};
	// as many of the first SHOWN entries as fit in a message with the rest (a reply's start
	// can be long); the others are listed by name
	let count = Math.min(SHOWN, entries.length);
	while (count > 0 && !fitsLimits(panel(count))) count--;
	return panel(count);
}

/** The form that adds a reply, or edits `editing` (its name and text are filled in). */
function form(t: Catalog, msg: Msg, editing?: Reply) {
	const value = editing ? boxValue(editing.text, editing.design) : "";
	return modal<Msg>({
		title: editing ? "Edit the reply" : "Add a reply",
		keepDraft: false,
		items: [
			nameInput(editing?.name),
			labelled({
				label: "Reply",
				description: editing
					? "Text, or a design code from the website. Empty: the reply is deleted."
					: "Text, or a design code from the website. Mentions in it don't ping.",
				key: "text",
				input: textInput({
					style: "paragraph",
					required: !editing,
					maxLength: MAX_MODAL_TEXT,
					...(value ? { value } : {}),
				}),
			}),
			modalText(designHint(t, editing?.text ?? "", editing?.design)),
		],
		on: msg,
	});
}

/** The name box of every form: typed after the prefix. */
function nameInput(name?: string, required = true) {
	return labelled({
		label: "Name",
		description: required
			? "Typed after the prefix. Not case sensitive."
			: "Typed after the prefix. Empty: the command is deleted.",
		key: "name",
		input: textInput({
			maxLength: 32,
			placeholder: "rules",
			required,
			...(name ? { value: name } : {}),
		}),
	});
}

/** The form that adds a quote list, or edits one (its name and link are filled in). */
function listForm(msg: Msg, editing?: { name: string; pasteId: string }) {
	return modal<Msg>({
		title: editing ? "Edit the quote list" : "Add a quote list",
		keepDraft: false,
		items: [
			nameInput(editing?.name),
			labelled({
				label: "Pastebin link",
				description: editing
					? "The paste with the quotes. Empty: the list is deleted."
					: "The paste with the quotes, like https://pastebin.com/NFuKYjUN",
				key: "link",
				input: textInput({
					required: !editing,
					maxLength: 100,
					placeholder: "https://pastebin.com/NFuKYjUN",
					...(editing
						? { value: `https://pastebin.com/${editing.pasteId}` }
						: {}),
				}),
			}),
			modalText(raw(QUOTE_LIST_HOWTO)),
		],
		on: msg,
	});
}

/** How a paste becomes quotes, and how members use the list. */
const QUOTE_LIST_HOWTO =
	'-# Put a blank line between quotes; end one with " - " and a name to credit it. I download the paste each time, so edits to it show at once. Members add a number for that quote, words for a quote with them, `single` for one line, `quickread` for a reply that goes after a second.';

/** The form that renames a panel's command, or deletes it. */
function panelCommandForm(msg: Msg, name: string, panelName?: string) {
	return modal<Msg>({
		title: "Edit the panel's command",
		keepDraft: false,
		items: [
			nameInput(name, false),
			modalText(
				raw(
					`-# It posts the role buttons saved${panelName ? ` as ${inlineCode(panelName)}` : ""}. To make a new message of role buttons, use /panel.`,
				),
			),
		],
		on: msg,
	});
}

/** The form a press opens, or undefined when the entry is gone. */
async function formFor(
	ctx: GuildCtx,
	msg: Msg,
	entry: Entry | undefined,
): Promise<Modal<Msg> | undefined> {
	if (msg.t === "add") return form(ctx.t, msg);
	if (msg.t === "addList") return listForm(msg);
	if (!entry) return undefined;
	// as stored now: a state stored earlier doesn't have every part
	const now = ownGet(await loadCustomCommands(ctx.guild.id), entry.name);
	if (!now) return undefined;
	switch (now.type) {
		case "reply":
			return form(ctx.t, msg, {
				name: entry.name,
				type: "reply",
				text: now.text,
				...optional("design", storedDesign(now.design)),
			});
		case "quotes":
			return listForm(msg, { name: entry.name, pasteId: now.pasteId });
		case "panel":
			return panelCommandForm(msg, entry.name, now.panelName);
	}
}

/** Saves what the form for `msg` (on `entry`) was submitted with. */
async function saveForm(
	ctx: GuildCtx,
	msg: Msg,
	entry: Entry | undefined,
	input: Input,
): Promise<{ outcome: Saved; name: string }> {
	const guildId = ctx.guild.id;
	const name = input.text("name");
	const was = entry ? { was: entry.name } : {};
	if (input.fields.has("text"))
		return {
			name,
			outcome: await saveReply(ctx, guildId, {
				...was,
				name,
				typed: input.text("text"),
			}),
		};
	if (input.fields.has("link")) {
		const link = input.text("link").trim();
		const pasteId = pasteIdOf(link);
		if (link && !pasteId) return { name, outcome: "not a paste link" };
		return {
			name,
			outcome: await saveCommand(ctx, guildId, {
				...was,
				name,
				command: pasteId ? { type: "quotes", pasteId } : undefined,
			}),
		};
	}
	// a panel's command: renamed, or deleted with an empty name
	if (!entry || entry.type !== "panel") return { name, outcome: "missing" };
	const now = ownGet(await loadCustomCommands(guildId), entry.name);
	if (now?.type !== "panel") return { name, outcome: "missing" };
	return {
		name,
		outcome: await saveCommand(ctx, guildId, {
			...was,
			name: name.trim() ? name : entry.name,
			command: name.trim() ? now : undefined,
		}),
	};
}

export const repliesPanel = element<State, Msg, InServer>({
	kind: "CUSTOMCMDS",
	home: (ctx) => load(ctx),
	openedBy: { slash: "command" },
	requires: manageServer,
	encode: (msg) =>
		msg.t === "edit"
			? ["e", String(msg.i)]
			: [msg.t === "add" ? "a" : msg.t === "addList" ? "l" : "s"],
	decode([tag, i]) {
		if (tag === "a") return { t: "add" };
		if (tag === "l") return { t: "addList" };
		if (tag === "s") return { t: "settings" };
		const n = Number(i);
		return tag === "e" && Number.isInteger(n) && n >= 0
			? { t: "edit", i: n }
			: undefined;
	},
	render,
	async update(state, msg, ctx) {
		if (msg.t === "settings") return { response: await openSettings(ctx) };
		const entry = msg.t === "edit" ? state.entries[msg.i] : undefined;
		if (!ctx.input?.fields.has("name")) {
			const opened = await formFor(ctx, msg, entry);
			return opened ? { modal: opened } : { state: await load(ctx) };
		}
		const { outcome, name } = await saveForm(ctx, msg, entry, ctx.input);
		const why = whyNot(
			outcome,
			name,
			(await callOf(ctx, savedRepliesCommand)).markdown,
		);
		const next = { state: await load(ctx) };
		return why ? { ...next, response: warning(why) } : next;
	},
});

export const savedRepliesCommand: Command = command({
	name: "command",
	docs: {
		path: "/help/customcommands/panel",
		description:
			"The server's saved replies and quote lists: add one, or edit or delete one.",
		examples: [],
		noExamples: "The panel is interactive.",
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		return repliesPanel.create(ctx, await load(ctx), {
			visibility: "private",
		});
	},
});

/** /settings: the saved replies page, in place of the pressed message. */
async function repliesPage(ctx: GuildCtx): Promise<Response> {
	return repliesPanel.swapIn(ctx, await load(ctx));
}

async function repliesSummary(ctx: GuildCtx): Promise<string> {
	const all = Object.values(await loadCustomCommands(ctx.guild.id));
	const replies = all.filter((c) => c.type === "reply").length;
	const lists = all.filter((c) => c.type === "quotes").length;
	const parts = [
		...(replies
			? [`${replies} ${plural(replies, "reply", "replies")}`]
			: []),
		...(lists ? [`${lists} quote ${plural(lists, "list")}`] : []),
	];
	return parts.length ? parts.join(", ") : "None yet.";
}

/** Its part of /settings. */
export const repliesArea: SettingsArea = {
	id: "replies",
	tag: "r",
	icon: "💬",
	name: "Saved replies",
	about: "Answers anyone can type after the prefix.",
	order: 70,
	open: repliesPage,
	summary: repliesSummary,
};
