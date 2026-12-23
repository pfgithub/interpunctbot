// `/savedreplies`: a private panel of the server's custom commands, a card each with an Edit
// button, 5 to a page, and a menu that jumps to one past the first page:
// - a saved reply shows the start of its text; Edit opens a form with its name and its text
//   (several lines, or a design code);
// - a quote list shows its paste on pastebin.com; Edit opens a form with its name and the
//   paste's link;
// - a panel's command (made before /rolebuttons, which posts saved role buttons) shows the
//   message it posts; Edit renames it.
// Each Edit form has a "Delete this …" box; a deleted one can be put back with Undo on the
// next press. Add a reply and Add a quote list open the same forms, empty. An answer that
// can't be a command is kept as a draft (save-reply.ts): its card says what's wrong, and its
// Edit opens its form with what was typed. How members use them is in a closed part below.

import { openSettings } from "../settings";
import {
	code,
	areaHeader,
	type SettingsArea,
	boxValue,
	button,
	callOf,
	cardList,
	checkbox,
	collapsible,
	jumpPage,
	type Plain,
	type Update,
	userPlain,
	command,
	type Command,
	type Design,
	designHint,
	element,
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
import {
	draftKey,
	loadCustomCommands,
	updateCustomCommands,
	type Draft,
	type Stored,
} from "./storage";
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
	/** the page shown, from 1 (none in a state stored before the list paged: 1) */
	page?: number;
	/** the command or draft deleted last, for Undo, until the next press */
	deleted?: { key: string; entry: Stored };
};

type Msg =
	| { t: "add" }
	| { t: "addList" }
	| { t: "edit"; i: number }
	| { t: "settings" }
	| { t: "page"; to: number }
	/** the jump menu; `value` is what was chosen (cardList) */
	| { t: "jump"; value?: string }
	| { t: "undo" };

async function load(
	ctx: GuildCtx,
	more: Pick<State, "page" | "deleted"> = {},
): Promise<State> {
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
	return { prefix: await guild.settings.loadPrefix(), entries, ...more };
}

/** An entry's name: a draft's as it would be stored. */
const nameOf = (e: Entry) => (e.type === "draft" ? replyName(e.typed) : e.name);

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

/** An entry's card: its name as members type it, then what it posts; a draft's problem. */
function entryCard(t: Catalog, prefix: string, e: Entry, i: number) {
	const name = code(typedCommand(prefix, nameOf(e)));
	const p = t.customCommands.panel;
	const edit = button<Msg>({ label: p.edit, on: { t: "edit", i } });
	switch (e.type) {
		case "reply":
			return {
				text: p.reply(name, !!e.design, userMarkdown(preview(e.text))),
				accessory: edit,
			};
		case "quotes":
			return { text: p.quoteList(name, e.pasteId), accessory: edit };
		case "panel":
			return {
				text: p.savedPanel(
					name,
					e.panelName ? code(e.panelName) : undefined,
				),
				accessory: edit,
			};
		case "draft":
			return {
				text: p.draft(
					name,
					e.value ? userMarkdown(preview(e.value)) : undefined,
				),
				accessory: edit,
				state: "warning" as const,
				problem: e.problem
					? p.draftProblem(treeText(e.problem))
					: p.draftFixed,
			};
	}
}

function render(state: State, ctx: Ctx) {
	const p = ctx.t.customCommands.panel;
	const firstReply = state.entries.find((e) => e.type === "reply");
	const list = cardList<Entry, Msg>(ctx.t, {
		items: state.entries,
		page: state.page ?? 1,
		card: (e, i) => entryCard(ctx.t, state.prefix, e, i),
		pageTo: (to) => ({ t: "page", to }),
		jump: {
			placeholder: p.jump,
			label: (e) => userPlain(typedCommand(state.prefix, nameOf(e))),
			on: { t: "jump" },
		},
		empty: { things: p.things },
	});
	const deleted = state.deleted;
	return layout<Msg>([
		...areaHeader<Msg>(ctx.t, repliesArea, { t: "settings" }),
		...(deleted
			? [
					section<Msg>(
						p.deleted(
							code(
								typedCommand(
									state.prefix,
									deleted.entry.type === "draft"
										? replyName(deleted.entry.name)
										: deleted.key,
								),
							),
						),
						button({
							label: p.undo,
							emoji: "↩️",
							on: { t: "undo" },
						}),
					),
				]
			: []),
		...list.blocks,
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
		collapsible<Msg>({
			label: p.howTitle,
			blocks: [
				textBlock(
					p.how(
						code(
							typedCommand(
								state.prefix,
								plainOf(firstReply?.name ?? p.sampleName),
							),
						),
					),
				),
			],
		}),
	]);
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
				description: p.replyAbout,
				key: "text",
				input: textInput({
					style: "paragraph",
					maxLength: MAX_MODAL_TEXT,
					...(value ? { value } : {}),
				}),
			}),
			modalText(designHint(t, editing?.text ?? "", editing?.design)),
			...(editing ? [deleteBox(p.deleteReply)] : []),
		],
		on: msg,
	});
}

/** The name box of every form: typed after the prefix. */
function nameInput(t: Catalog, name?: string) {
	const p = t.customCommands.panel;
	return labelled({
		label: p.name,
		description: p.nameAbout,
		key: "name",
		input: textInput({
			maxLength: 32,
			placeholder: p.sampleName,
			...(name ? { value: name } : {}),
		}),
	});
}

/** An Edit form's box that deletes the command (or draft) instead of saving it. */
const deleteBox = (label: Plain) =>
	labelled({ label, key: "delete", input: checkbox() });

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
				description: p.linkAbout,
				key: "link",
				input: textInput({
					maxLength: 100,
					placeholder: p.linkSample,
					...(editing?.link ? { value: editing.link } : {}),
				}),
			}),
			modalText(p.howTo),
			...(editing ? [deleteBox(p.deleteList)] : []),
		],
		on: msg,
	});
}

/** The form that renames a panel's command, or deletes it (its box). */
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
			nameInput(t, name),
			modalText(p.panelAbout(panelName ? code(panelName) : undefined)),
			deleteBox(p.deletePanel),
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

/** Each press's tag in its custom_id; posted panels keep theirs, so they don't change. */
const TAG = {
	add: "a",
	addList: "l",
	settings: "s",
	edit: "e",
	page: "p",
	jump: "j",
	undo: "z",
} as const;

/** Deletes a command or draft by its key; what was deleted, or undefined if it was gone. */
async function deleteEntry(
	guildId: string,
	key: string,
): Promise<{ key: string; entry: Stored } | undefined> {
	return await updateCustomCommands(guildId, (all) => {
		const entry = ownGet(all, key);
		if (!entry) return undefined;
		delete all[key];
		return { key, entry };
	});
}

/**
 * Undo: the command deleted last is back under its name (a draft under a new key), unless
 * another command took the name meanwhile.
 */
async function undoDelete(
	ctx: GuildCtx,
	deleted: { key: string; entry: Stored },
	page: number | undefined,
): Promise<Update<State, Msg>> {
	const back = await updateCustomCommands(ctx.guild.id, (all) => {
		if (deleted.entry.type === "draft") {
			all[draftKey(all)] = deleted.entry;
			return true;
		}
		if (Object.hasOwn(all, deleted.key)) return false;
		all[deleted.key] = deleted.entry;
		return true;
	});
	const state = await load(ctx, { page });
	return back
		? { state }
		: {
				state,
				response: warning(
					ctx.t.customCommands.panel.undoTaken(code(deleted.key)),
				),
			};
}

export const repliesPanel = element<State, Msg, InServer>({
	kind: "CUSTOMCMDS",
	home: (ctx) => load(ctx),
	openedBy: { slash: "savedreplies", text: "savedreplies" },
	requires: manageServer,
	encode(msg) {
		switch (msg.t) {
			case "edit":
				return [TAG.edit, String(msg.i)];
			case "page":
				return [TAG.page, String(msg.to)];
			default:
				return [TAG[msg.t]];
		}
	},
	decode([tag, a]) {
		const n = Number(a);
		const index = Number.isInteger(n) && n >= 0 ? n : undefined;
		switch (tag) {
			case TAG.add:
				return { t: "add" };
			case TAG.addList:
				return { t: "addList" };
			case TAG.settings:
				return { t: "settings" };
			case TAG.undo:
				return { t: "undo" };
			// the menu's choice comes after its tag
			case TAG.jump:
				return { t: "jump", ...optional("value", a) };
			case TAG.edit:
				return index === undefined
					? undefined
					: { t: "edit", i: index };
			case TAG.page:
				return index === undefined || index < 1
					? undefined
					: { t: "page", to: index };
			default:
				return undefined;
		}
	},
	render,
	async update(state, msg, ctx) {
		// Undo is for the press right after the delete
		const page = state.page;
		switch (msg.t) {
			case "settings":
				return { response: await openSettings(ctx) };
			case "page":
				return { state: await load(ctx, { page: msg.to }) };
			case "jump":
				return {
					state: await load(ctx, {
						page: jumpPage(msg.value) ?? page,
					}),
				};
			case "undo":
				return state.deleted
					? await undoDelete(ctx, state.deleted, page)
					: {};
			default:
				break;
		}
		const entry = msg.t === "edit" ? state.entries[msg.i] : undefined;
		if (!ctx.input?.fields.has("name")) {
			const opened = await formFor(ctx, msg, entry);
			return opened
				? { modal: opened }
				: { state: await load(ctx, { page }) };
		}
		if (
			entry &&
			ctx.input.fields.has("delete") &&
			ctx.input.checked("delete")
		) {
			const deleted = await deleteEntry(ctx.guild.id, entry.name);
			return deleted
				? { state: await load(ctx, { page, deleted }) }
				: {
						state: await load(ctx, { page }),
						response: warning(ctx.t.customCommands.whyNot.missing),
					};
		}
		const { outcome, name } = await saveForm(ctx, entry, ctx.input);
		const why = whyNot(
			ctx.t,
			outcome,
			name,
			await callOf(ctx, savedRepliesCommand),
		);
		const next = { state: await load(ctx, { page }) };
		return why ? { ...next, response: warning(why) } : next;
	},
});

export const savedRepliesCommand: Command = command({
	name: "savedreplies",
	docs: {
		path: "/help/customcommands/panel",
		description: (t) => t.customCommands.panel.description,
		examples: [],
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

/** How many replies and quote lists, and how many answers don't run yet (⚠️: the hub's Needs fixing). */
async function repliesSummary(ctx: GuildCtx) {
	const all = Object.values(await loadCustomCommands(ctx.guild.id));
	const replies = all.filter((c) => c.type === "reply").length;
	const lists = all.filter((c) => c.type === "quotes").length;
	const drafts = all.filter((c) => c.type === "draft").length;
	return ctx.t.customCommands.panel.summary(replies, lists, drafts);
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
