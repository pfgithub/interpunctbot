// `/command`: a private panel of the server's custom commands, each with an Edit button:
// - a saved reply shows the start of its text; Edit opens a form with its name and its text
//   (several lines, or a design code), and an empty text deletes it;
// - a quote list shows its paste on pastebin.com; Edit opens a form with its name and the
//   paste's link, and an empty link deletes it;
// - a panel's command (made before /panel, which posts a saved role-button message) shows
//   the message it posts; Edit renames it, and an empty name deletes it.
// Add a reply and Add a quote list open the same forms, empty. An answer that can't be a
// command is kept as a draft (save-reply.ts): its card says what's wrong, and its Edit opens
// its form with what was typed.

import { openSettings } from "../settings";
import {
	code,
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
	type Response,
	row,
	section,
	storedDesign,
	textBlock,
	textInput,
	typedCommand,
	warning,
	userMarkdown,
	type Catalog,
	type Ctx,
	type Text,
	type TextNode,
	treeText,
} from "../../framework";
import {
	draftProblem,
	problemText,
	replyName,
	saveTyped,
	whyNot,
	type Saved,
	type Typed,
} from "./save-reply";
import { loadCustomCommands, type Draft } from "./storage";
import { ownGet } from "../../../lib/safekeys";
import { optional } from "../../../lib/optional";
import { truncate } from "../../../lib/text";
import { plainOf } from "../../framework";

type Reply = { name: string; type: "reply"; text: string; design?: Design };
/** `pasteId` and `panelName`: none in a state stored before the panel showed them */
type Entry =
	| Reply
	| { name: string; type: "quotes"; pasteId?: string }
	| { name: string; type: "panel"; panelName?: string }
	| {
			/** its key (storage.ts draftKey) */
			name: string;
			type: "draft";
			of: Draft["of"];
			/** the name as typed */
			typed: string;
			/** the start of a reply's text */
			value: string;
			/** what's wrong with it, as its text's tree; none if nothing is any more */
			problem?: TextNode;
	  };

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
	const editWith = await callOf(ctx, savedRepliesCommand);
	const entries = Object.entries(all)
		.map(([name, c]): Entry => {
			if (c.type === "draft") {
				const problem = draftProblem(ctx, all, c);
				return {
					name,
					type: "draft",
					of: c.of,
					typed: c.name,
					value: c.of === "reply" ? truncate(c.value, 400) : "",
					...(problem
						? {
								problem: problemText(
									ctx.t,
									problem,
									c.name,
									editWith,
								).node,
							}
						: {}),
				};
			}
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
		// by name, a draft after the command of its name
		.sort(
			(a, b) =>
				nameOf(a).localeCompare(nameOf(b)) ||
				Number(a.type === "draft") - Number(b.type === "draft"),
		);
	return { prefix: await guild.settings.loadPrefix(), entries };
}

/** An entry's name: a draft's as it would be stored. */
const nameOf = (e: Entry) => (e.type === "draft" ? replyName(e.typed) : e.name);

/** "And" the commands as members type them, the first NAMES_MAX of them, then how many more. */
function andNames(t: Catalog, prefix: string, entries: Entry[]): Text {
	const names = entries
		.slice(0, NAMES_MAX)
		.map((e) => code(typedCommand(prefix, nameOf(e))));
	return t.customCommands.panel.andOthers(
		names,
		entries.length - names.length,
	);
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
function entryText(t: Catalog, prefix: string, e: Entry): Text {
	const name = code(typedCommand(prefix, nameOf(e)));
	const p = t.customCommands.panel;
	switch (e.type) {
		case "reply":
			return p.reply(name, !!e.design, userMarkdown(preview(e.text)));
		case "quotes":
			return p.quoteList(name, e.pasteId);
		case "panel":
			return p.savedPanel(
				name,
				e.panelName ? code(e.panelName) : undefined,
			);
		case "draft":
			return p.draft(
				name,
				e.problem && treeText(e.problem),
				e.value ? userMarkdown(preview(e.value)) : undefined,
			);
	}
}

function render(state: State, ctx: Ctx) {
	const entries = state.entries.map((e, i) => ({ e, i }));
	const firstReply = state.entries.find((e) => e.type === "reply");
	const p = ctx.t.customCommands.panel;
	const about = p.about(
		code(
			typedCommand(
				state.prefix,
				plainOf(firstReply?.name ?? p.sampleName),
			),
		),
	);
	const hiddenText = (hidden: { e: Entry }[]) =>
		hidden.length
			? andNames(
					ctx.t,
					state.prefix,
					hidden.map(({ e }) => e),
				)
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
								[entryText(ctx.t, state.prefix, e)],
								button({ label: p.edit, on: { t: "edit", i } }),
							),
						)
					: [textBlock(p.none)]),
				...(hidden ? [textBlock(hidden)] : []),
			]),
			row<Msg>(
				button({
					label: p.addReply,
					emoji: "➕",
					style: "primary",
					on: { t: "add" },
				}),
				button({
					label: p.addList,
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
	const p = t.customCommands.panel;
	const value = editing ? boxValue(editing.text, editing.design) : "";
	return modal<Msg>({
		title: editing ? p.editReply : p.addReply,
		items: [
			nameInput(t, editing?.name),
			labelled({
				label: p.replyLabel,
				description: editing ? p.replyAboutEditing : p.replyAbout,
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
function nameInput(t: Catalog, name?: string, required = true) {
	const p = t.customCommands.panel;
	return labelled({
		label: p.name,
		description: required ? p.nameAbout : p.nameAboutDeletes,
		key: "name",
		input: textInput({
			maxLength: 32,
			placeholder: p.sampleName,
			required,
			...(name ? { value: name } : {}),
		}),
	});
}

/** The form that adds a quote list, or edits one (its name and link are filled in). */
function listForm(
	t: Catalog,
	msg: Msg,
	editing?: { name: string; link: string },
) {
	const p = t.customCommands.panel;
	return modal<Msg>({
		title: editing ? p.editList : p.addList,
		items: [
			nameInput(t, editing?.name),
			labelled({
				label: p.link,
				description: editing ? p.linkAboutEditing : p.linkAbout,
				key: "link",
				input: textInput({
					required: !editing,
					maxLength: 100,
					placeholder: p.linkSample,
					...(editing?.link ? { value: editing.link } : {}),
				}),
			}),
			modalText(p.howTo),
		],
		on: msg,
	});
}

/** The form that renames a panel's command, or deletes it. */
function panelCommandForm(
	t: Catalog,
	msg: Msg,
	name: string,
	panelName?: string,
) {
	const p = t.customCommands.panel;
	return modal<Msg>({
		title: p.editPanel,
		items: [
			nameInput(t, name, false),
			modalText(p.panelAbout(panelName ? code(panelName) : undefined)),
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
	if (msg.t === "addList") return listForm(ctx.t, msg);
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
			return listForm(ctx.t, msg, {
				name: entry.name,
				link: `https://pastebin.com/${now.pasteId}`,
			});
		case "panel":
			return panelCommandForm(ctx.t, msg, entry.name, now.panelName);
		case "draft":
			// what was typed, as it was typed
			switch (now.of) {
				case "reply":
					return form(ctx.t, msg, {
						name: now.name,
						type: "reply",
						text: now.value,
					});
				case "quotes":
					return listForm(ctx.t, msg, {
						name: now.name,
						link: now.value,
					});
				case "panel":
					return panelCommandForm(ctx.t, msg, now.name, now.value);
			}
	}
}

/** What the form for `msg` (on `entry`) was submitted with, or undefined when its entry is gone. */
async function typedIn(
	ctx: GuildCtx,
	entry: Entry | undefined,
	input: Input,
): Promise<Typed | undefined> {
	const name = input.text("name");
	if (input.fields.has("text"))
		return { of: "reply", name, value: input.text("text") };
	if (input.fields.has("link"))
		return { of: "quotes", name, value: input.text("link") };
	// a panel's command (or its draft): renamed, or deleted with an empty name
	if (!entry) return undefined;
	const now = ownGet(await loadCustomCommands(ctx.guild.id), entry.name);
	if (now?.type === "panel")
		return { of: "panel", name, value: now.panelName };
	if (now?.type === "draft" && now.of === "panel")
		return { of: "panel", name, value: now.value };
	return undefined;
}

/** Saves what the form for `msg` (on `entry`) was submitted with. */
async function saveForm(
	ctx: GuildCtx,
	entry: Entry | undefined,
	input: Input,
): Promise<{ outcome: Saved; name: string }> {
	const name = input.text("name");
	const typed = await typedIn(ctx, entry, input);
	if (!typed) return { name, outcome: "missing" };
	const of = entry
		? entry.type === "draft"
			? { draft: entry.name }
			: { was: entry.name }
		: {};
	return {
		name,
		outcome: await saveTyped(ctx, ctx.guild.id, { ...of, ...typed }),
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
		const { outcome, name } = await saveForm(ctx, entry, ctx.input);
		const why = whyNot(
			ctx.t,
			outcome,
			name,
			await callOf(ctx, savedRepliesCommand),
		);
		const next = { state: await load(ctx) };
		return why ? { ...next, response: warning(why) } : next;
	},
});

export const savedRepliesCommand: Command = command({
	name: "command",
	docs: {
		path: "/help/customcommands/panel",
		description: (t) => t.customCommands.panel.description,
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

async function repliesSummary(ctx: GuildCtx) {
	const all = Object.values(await loadCustomCommands(ctx.guild.id));
	const replies = all.filter((c) => c.type === "reply").length;
	const lists = all.filter((c) => c.type === "quotes").length;
	return ctx.t.customCommands.panel.summary(replies, lists);
}

/** Its part of /settings. */
export const repliesArea: SettingsArea = {
	id: "replies",
	tag: "r",
	icon: "💬",
	name: (t) => t.customCommands.panel.areaName,
	order: 70,
	open: repliesPage,
	summary: repliesSummary,
};
