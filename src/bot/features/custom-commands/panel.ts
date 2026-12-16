// `/command`: a private panel of the server's saved replies, each with the start of its text
// and an Edit button that opens a form with its name and its text (several lines, or a
// design code); an empty text deletes it. Quote lists and panel commands are listed by name;
// their own commands manage them.

import { openSettings } from "../settings";
import {
	type SettingsArea,
	callMarkdown,
	boxValue,
	button,
	callOf,
	code,
	command,
	type Command,
	container,
	type Design,
	designHint,
	element,
	fitsLimits,
	type GuildCtx,
	type InServer,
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
} from "../../framework";
import { saveReply, whyNot } from "./save-reply";
import { listsEdit } from "./commands";
import { loadCustomCommands } from "./storage";
import { plural } from "../../../lib/text";

type Reply = { name: string; type: "reply"; text: string; design?: Design };
type Entry = Reply | { name: string; type: "quotes" | "panel" };

type State = {
	prefix: string;
	entries: Entry[];
	/** `lists edit` as the reader types it (callMarkdown); none in a state stored without it */
	editLists?: string;
};

type Msg = { t: "add" } | { t: "edit"; i: number } | { t: "settings" };

/** A message holds at most 40 components: the replies past these are listed by name. */
const SHOWN = 15;
/** How many names a line of other replies (or of quote lists and panels) lists. */
const NAMES_MAX = 20;

async function load(ctx: GuildCtx): Promise<State> {
	const guild = ctx.guild;
	const all = await loadCustomCommands(guild.id);
	const entries = Object.entries(all)
		.map(([name, c]): Entry => {
			if (c.type !== "reply") return { name, type: c.type };
			const design = storedDesign(c.design);
			return {
				name,
				type: "reply",
				text: c.text,
				...(design ? { design } : {}),
			};
		})
		.sort((a, b) => a.name.localeCompare(b.name));
	return {
		prefix: await guild.settings.loadPrefix(),
		entries,
		editLists: await callMarkdown(ctx, listsEdit),
	};
}

/** User text in code style (the framework's code), as markdown. */
const inline = (s: string) => code(s).markdown;

/** The commands as members type them, the first NAMES_MAX of them, then how many more. */
function namesText(prefix: string, entries: Entry[]): string {
	const names = entries
		.slice(0, NAMES_MAX)
		.map((e) => inline(typedCommand(prefix, e.name)));
	const more = entries.length - names.length;
	if (more > 0) names.push(`${more} more`);
	return names.join(", ");
}

/** The start of a reply, as a quote. */
function preview(text: string): string {
	const lines = text.split("\n").slice(0, 4);
	const joined = lines.join("\n");
	const short = joined.length > 300 ? joined.slice(0, 299) + "…" : joined;
	const more = text.length > short.length ? "\n> …" : "";
	return (
		short
			.split("\n")
			.map((l) => "> " + l)
			.join("\n") + more
	);
}

function render(state: State) {
	const replies = state.entries.flatMap((e, i): { e: Reply; i: number }[] =>
		e.type === "reply" ? [{ e, i }] : [],
	);
	const others = state.entries.filter((e) => e.type !== "reply");
	const name = (e: Entry) => inline(typedCommand(state.prefix, e.name));
	const header = `## 💬 Saved replies\n-# Anyone can type one after the prefix, like ${inline(typedCommand(state.prefix, replies[0]?.e.name ?? "rules"))}. To answer someone, open the menu on their message: Apps → interpunct → Answer with a saved reply.`;
	const othersText = others.length
		? `-# Quote lists and panels: ${namesText(state.prefix, others)}. ${state.editLists ? `Change them with ${state.editLists} and the panel editor.` : ""}`
		: undefined;
	const entryText = (e: Reply) =>
		`**${name(e)}**${e.design ? " ✨" : ""}\n${preview(e.text)}`;
	const hiddenText = (hidden: { e: Reply }[]) =>
		hidden.length
			? `-# And ${namesText(
					state.prefix,
					hidden.map(({ e }) => e),
				)}.`
			: undefined;
	const panel = (count: number) => {
		const shown = replies.slice(0, count);
		const hidden = hiddenText(replies.slice(count));
		return layout<Msg>([
			row<Msg>(
				button({ label: "‹ All settings", on: { t: "settings" } }),
			),
			textBlock(raw(header)),
			container<Msg>({}, [
				...(replies.length
					? shown.map(({ e, i }) =>
							section<Msg>(
								[raw(entryText(e))],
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
				...(othersText ? [textBlock(raw(othersText))] : []),
			]),
			row<Msg>(
				button({
					label: "Add a reply",
					emoji: "➕",
					style: "primary",
					on: { t: "add" },
				}),
			),
		]);
	};
	// as many of the first SHOWN replies as fit in a message with the rest (a reply's start
	// can be long); the others are listed by name
	let count = Math.min(SHOWN, replies.length);
	while (count > 0 && !fitsLimits(panel(count))) count--;
	return panel(count);
}

/** The form that adds a reply, or edits `editing` (its name and text are filled in). */
function form(msg: Msg, editing?: Reply) {
	const value = editing ? boxValue(editing.text, editing.design) : "";
	return modal<Msg>({
		title: editing ? "Edit the reply" : "Add a reply",
		keepDraft: false,
		items: [
			labelled({
				label: "Name",
				description: "Typed after the prefix. Not case sensitive.",
				key: "name",
				input: textInput({
					maxLength: 32,
					placeholder: "rules",
					...(editing ? { value: editing.name } : {}),
				}),
			}),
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
			modalText(raw(designHint(editing?.text ?? "", editing?.design))),
		],
		on: msg,
	});
}

export const repliesPanel = element<State, Msg, InServer>({
	kind: "CUSTOMCMDS",
	home: (ctx) => load(ctx),
	openedBy: { slash: "command" },
	requires: manageServer,
	encode: (msg) =>
		msg.t === "edit" ? ["e", String(msg.i)] : [msg.t === "add" ? "a" : "s"],
	decode([tag, i]) {
		if (tag === "a") return { t: "add" };
		if (tag === "s") return { t: "settings" };
		const n = Number(i);
		return tag === "e" && Number.isInteger(n) && n >= 0
			? { t: "edit", i: n }
			: undefined;
	},
	render,
	async update(state, msg, ctx) {
		if (msg.t === "settings") return { response: await openSettings(ctx) };
		const guildId = ctx.guild.id;
		const entry = msg.t === "edit" ? state.entries[msg.i] : undefined;
		if (msg.t === "edit" && entry?.type !== "reply")
			return { state: await load(ctx) };
		if (!ctx.input?.fields.has("name"))
			return {
				modal: form(msg, entry?.type === "reply" ? entry : undefined),
			};
		const name = ctx.input.text("name");
		const outcome = await saveReply(ctx, guildId, {
			...(entry ? { was: entry.name } : {}),
			name,
			typed: ctx.input.text("text"),
		});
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
			"The server's saved replies: add one, or edit one's name and text.",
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
	const n = Object.values(await loadCustomCommands(ctx.guild.id)).filter(
		(c) => c.type === "reply",
	).length;
	return n ? `${n} ${plural(n, "reply", "replies")}` : "None yet.";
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
