// The panel editor: a message, only usable by the member who opened it, where they write a
// panel's text, add buttons (text, emoji, color, and what pressing does: nothing, give a
// role, open a link), preview it, save it for themselves or the server, and send it.
//
// It is a persistent element (kind PANL, stored in `elements`). Its button names
// ("SET_CONTENT", "EDITBTN,0,1") are on editor messages already posted, so they keep this
// format; such messages' GAME custom_ids reach it through the games' legacy route. Each screen
// lists its buttons with what pressing them does; a press draws the screen of the stored
// state again and runs the pressed button. A button whose name the screen doesn't have
// draws the editor again.
//
// Text, a button's emoji and its role are asked for in a modal; its submit comes back to
// the button that opened it.

import { isPrototypeKey, ownGet } from "../../../lib/safekeys";
import {
	canManageRole,
	commandRef,
	element,
	fail,
	labelled,
	md,
	modal,
	onlyFor,
	raw,
	reply,
	selectInput,
	textInput,
	update,
	type Button,
	type Ctx,
	type ModalItem,
	type Msg,
	type Text,
	type Update,
} from "../../framework";
import { tagged } from "../customCommands/commands";
import { updateCustomCommands } from "../customCommands/storage";
import {
	STYLES,
	invalidLabel,
	managesServer,
	invalidURL,
	panelMessage,
	type PanelButton,
	type SavedPanel,
	type Style,
} from "./panel";
import {
	insertPanel,
	loadPanel,
	overwritePanel,
	panelListing,
	recentPanels,
	type PanelListing,
} from "./storage";
import { emoji } from "../../framework";

type Mode =
	| { kind: "home" }
	| {
			kind: "save_panel";
			mode: "save" | "load" | "send";
			/** undefined: the member may not use the server's panels */
			guild_panels: PanelListing[] | undefined;
			user_panels: PanelListing[];
	  }
	| {
			kind: "confirm_overwrite";
			name: string;
			last_updated: number;
			created_by: string;
			save_to: string;
	  }
	| { kind: "saved" }
	| { kind: "root"; show_last?: true }
	| { kind: "edit_button"; btn_row: number; btn_col: number }
	| { kind: "edit_action"; btn_row: number; btn_col: number }
	| { kind: "close" };

/** The stored state. Rows already stored must keep loading: don't rename or remove fields. */
export type EditorState = SavedPanel & {
	initiator: string;
	last_saved: number;
	last_saved_as?: { to: "user" | "guild"; name: string };
	edit_mode: Mode;
};

/** A button press, or the submit of the modal a button opened. */
type EditorMsg = { press: string } | { submit: string };
type EditorUpdate = Update<EditorState, EditorMsg>;
type Handler = (ctx: Ctx) => EditorUpdate | Promise<EditorUpdate>;

/** What pressing an editor button does. */
type Act =
	| { press: Handler }
	/** asks for a text in a modal, then `submit` */
	| {
			text: {
				value: string;
				long?: true;
				submit(
					value: string,
					ctx: Ctx,
				): EditorUpdate | Promise<EditorUpdate>;
			};
	  }
	/** asks with a modal of labelled inputs, then `submit` reads them from ctx.input */
	| { ask: { title: string; items: ModalItem[] }; submit: Handler };

type EditorButton = {
	label: string;
	style: Style;
	disabled?: boolean;
	/** a custom emoji's id, or `<:name:id>` */
	emoji?: string;
} & (
	| { name?: undefined }
	| {
			name: string;
			act: Act;
			/** anyone may press it (default: only the member editing) */
			anyone?: true;
	  }
);

type Screen = { content: string; rows: EditorButton[][] };

const inert = (
	label: string,
	style: Style,
	disabled?: boolean,
): EditorButton => ({ label, style, disabled });
const btn = (
	label: string,
	style: Style,
	name: string,
	act: Act | Handler,
	opts: { disabled?: boolean; anyone?: true } = {},
): EditorButton => ({
	label,
	style,
	name,
	act: typeof act === "function" ? { press: act } : act,
	...opts,
});

/** A button the old editor shows but never finished */
const NOT_YET = "This button doesn't do anything yet.";
const err = (text: string | Text): EditorUpdate => ({
	response: fail(typeof text === "string" ? raw(text) : text),
});
const hidden = (message: Msg): EditorUpdate => ({
	response: reply(message, { visibility: "private" }),
});
const plain = (content: string): Msg => ({
	text: raw(content || "​"),
	embeds: [],
	rows: [],
});

/** The panel as the editor holds it. */
const savedPanel = (s: EditorState): SavedPanel => ({
	rows: s.rows,
	content: s.content,
});

/** The editor's first state: a new panel, or the list of saved ones to open or send. */
export async function newEditor(
	ctx: Ctx,
	mode: "new" | "edit" | "send",
): Promise<EditorState> {
	return {
		initiator: ctx.user.id,
		rows: [],
		edit_mode:
			mode === "new"
				? { kind: "home" }
				: await listScreen(ctx, mode === "edit" ? "load" : "send"),
		last_saved: ctx.now(),
	};
}

/** The editor with the saved panel `name` of `owner` (the server, or the ctx's user) open. */
export function openedEditor(
	ctx: Ctx,
	initiator: string,
	owner: string,
	name: string,
	found: { panel: SavedPanel; lastUpdated: number },
): EditorState {
	return {
		...found.panel,
		initiator,
		last_saved: found.lastUpdated,
		last_saved_as: { to: owner === ctx.user.id ? "user" : "guild", name },
		edit_mode: { kind: "home" },
	};
}

/** The saved panels a member may open: the server's (if they manage the bot) and their own. */
async function listScreen(
	ctx: Ctx,
	mode: "save" | "load" | "send",
): Promise<Mode> {
	const [guild_panels, user_panels] = await Promise.all([
		recentPanels(ctx.guild!.id),
		recentPanels(ctx.user.id),
	]);
	return {
		kind: "save_panel",
		mode,
		guild_panels: (await managesServer(ctx)) ? guild_panels : undefined,
		user_panels,
	};
}

/** The modal that asks for a text: one box, prefilled with `value`. */
function textModal(value: string, long: boolean, on: EditorMsg) {
	return modal({
		title: "Text Input",
		fields: [
			{
				label: "Text",
				key: "value",
				style: long ? "paragraph" : "short",
				value,
				placeholder: "",
				required: true,
				minLength: 0,
				maxLength: 2000,
			},
		],
		on,
	});
}

// The modal's message is the button's name with `.` for `,` after a `~`, one part, so the
// values Discord appends to the parts don't mix with the name.
const SUBMIT = "~";
function encode(msg: EditorMsg): string[] {
	return "press" in msg
		? msg.press.split(",")
		: [SUBMIT + msg.submit.replaceAll(",", ".")];
}
function decode(parts: string[]): EditorMsg | undefined {
	if (parts[0]?.startsWith(SUBMIT))
		return { submit: parts[0].slice(1).replaceAll(".", ",") };
	return { press: parts.join(",") };
}

export const panelEditor = element<EditorState, EditorMsg>({
	kind: "PANL",
	// the editor's presses were counted with the button games'
	usageKey: "GAME",
	requires: { guild: true },
	encode,
	decode,
	render: (state) => renderScreen(screen(state)),
	async update(stored, msg, ctx) {
		// the handlers change this copy and answer it as the new state
		const state = structuredClone(stored);
		const name = "press" in msg ? msg.press : msg.submit;
		const pressed = screen(state)
			.rows.flat()
			.find((b) => b.name === name);
		// another screen's button, or the Cancel of the old role and emoji prompts
		if (pressed?.name === undefined) return { state };
		if (!pressed.anyone && ctx.user.id !== state.initiator)
			return err(
				onlyFor(
					state.initiator,
					"use these buttons",
					md`To edit a panel yourself, use ${await commandRef(ctx, "panel")}.`,
				),
			);
		const act = pressed.act;
		if ("press" in msg) {
			if ("press" in act) return await act.press(ctx);
			const on = { submit: name };
			if ("text" in act)
				return {
					modal: textModal(act.text.value, !!act.text.long, on),
				};
			return { modal: modal({ ...act.ask, on }) };
		}
		if ("text" in act)
			return await act.text.submit(ctx.input?.text("value") ?? "", ctx);
		if ("ask" in act) return await act.submit(ctx);
		return { state };
	},
});

function renderScreen(s: Screen): Msg<EditorMsg> {
	return {
		text: raw(s.content),
		embeds: [],
		rows: s.rows.map((row) => row.map(renderButton)),
	};
}

function renderButton(b: EditorButton): Button<EditorMsg> {
	const label = b.label.trim() || "​";
	const common = {
		type: "button" as const,
		label, // the framework cuts it to Discord's 80 characters
		style: STYLES[b.style],
		disabled: b.disabled,
		...(b.emoji ? { emoji: b.emoji } : {}),
	};
	return b.name === undefined
		? { ...common, customId: "NONE" }
		: { ...common, on: { press: b.name } };
}

/** A panel button as the editor shows it: inert-looking emoji, links as gray buttons. */
function previewButton(
	b: PanelButton,
	name: string,
	act: Handler,
): EditorButton {
	return {
		...btn(
			b.label.substring(0, 80) || "​",
			b.action.kind === "link" ? "secondary" : b.color,
			name,
			act,
			{ disabled: false },
		),
		// a placeholder: an emoji the bot can't use would make Discord refuse the editor
		...(b.emoji ? { emoji: emoji("e_a") } : {}),
	};
}

function screen(state: EditorState): Screen {
	const mode = state.edit_mode;
	switch (mode.kind) {
		case "home":
			return home(state);
		case "save_panel":
			return saveScreen(state, mode);
		case "close":
			return { content: "Closed", rows: [] };
		case "confirm_overwrite":
			return confirmOverwrite(state, mode);
		case "saved":
			return saved(state);
		case "root":
			return root(state, mode);
		case "edit_button":
			return editButton(state, mode);
		case "edit_action":
			return editAction(state, mode);
	}
}

const plural = (n: number, word: string) =>
	n + " " + word + (n !== 1 ? "s" : "");

function home(state: EditorState): Screen {
	const buttonCount = state.rows.reduce((t, r) => t + r.length, 0);
	return {
		content: "​",
		rows: [
			[
				inert("Content:", "secondary", true),
				...(state.content
					? [
							btn(
								state.content.length + "/2000 characters",
								"secondary",
								"show_content",
								() => hidden(plain(state.content ?? "")),
								{ disabled: false },
							),
						]
					: []),
				btn(
					"🖉 Edit",
					state.content ? "secondary" : "primary",
					"SET_CONTENT",
					{
						text: {
							value: state.content ?? "",
							long: true,
							submit(value) {
								state.content = value;
								return { state };
							},
						},
					},
				),
			],
			[
				inert("Buttons:", "secondary", true),
				...(state.rows.length > 0
					? [
							inert(
								plural(state.rows.length, "row") +
									", " +
									plural(buttonCount, "button"),
								"secondary",
								false,
							),
						]
					: []),
				btn(
					"🖉 Edit",
					state.rows.length > 0 ? "secondary" : "primary",
					"EDIT_BUTTONS",
					() => {
						if (state.rows.length === 0) {
							state.rows.push([newButton("Button")]);
							state.edit_mode = {
								kind: "edit_button",
								btn_row: 0,
								btn_col: 0,
							};
							return { state };
						}
						state.edit_mode = { kind: "root" };
						return { state };
					},
				),
			],
			[
				btn("🖫 Save Panel", "accept", "SAVE", async (ctx) => {
					state.edit_mode = await listScreen(ctx, "save");
					return { state };
				}),
				btn("👁 Preview", "primary", "PREVIEW", (ctx) =>
					hidden(
						panelMessage(ctx, savedPanel(state), "preview").message,
					),
				),
			],
		],
	};
}

const newButton = (label: string): PanelButton => ({
	color: "secondary",
	label,
	action: { kind: "nothing" },
});

/** Remembers a save the editor made, and shows that it's saved. */
function markSaved(
	state: EditorState,
	to: "user" | "guild",
	name: string,
	now: number,
): EditorUpdate {
	state.edit_mode = { kind: "saved" };
	state.last_saved = now;
	state.last_saved_as = { to, name };
	return { state };
}

function saveScreen(
	state: EditorState,
	list: Extract<Mode, { kind: "save_panel" }>,
): Screen {
	const opening = list.mode === "load" || list.mode === "send";

	/** Saves the panel under a new name (asked for), unless that name is taken. */
	const saveAs = (owner: "author" | "guild"): Act => ({
		text: {
			value: "",
			async submit(name, ctx) {
				if (name.length > 60)
					return err("Name must be at most 60 characters");
				if (owner === "guild" && !(await managesServer(ctx)))
					return err(NO_SERVER_SAVE);
				const ownerId = owner === "guild" ? ctx.guild!.id : ctx.user.id;
				const previous = await panelListing(ownerId, name);
				if (previous) {
					state.edit_mode = {
						kind: "confirm_overwrite",
						name,
						last_updated: previous.last_updated,
						created_by: previous.created_by,
						save_to: ownerId,
					};
					return { state };
				}
				const now = ctx.now();
				await insertPanel(
					ownerId,
					name,
					ctx.user.id,
					now,
					savedPanel(state),
				);
				return markSaved(
					state,
					owner === "author" ? "user" : "guild",
					name,
					now,
				);
			},
		},
	});

	/** Opens a saved panel in the editor, or sends it in place of the list. */
	const open =
		(ownerId: (ctx: Ctx) => string, name: string, mode: "load" | "send") =>
		async (ctx: Ctx): Promise<EditorUpdate> => {
			const owner = ownerId(ctx);
			// the list showed the server's panels if they managed the bot then
			if (owner !== ctx.user.id && !(await managesServer(ctx)))
				return err(
					"You need permission to manage the bot to use this server's panels.",
				);
			const found = await loadPanel(owner, name);
			if (!found) return err("not found? name:[" + name + "]");
			const opened = openedEditor(
				ctx,
				state.initiator,
				owner,
				name,
				found,
			);
			if (mode === "load") return { state: opened };
			const shown = panelMessage(ctx, savedPanel(opened), "send");
			return "error" in shown
				? err(shown.error)
				: { response: update(shown.message) };
		};

	const listed = (
		panels: PanelListing[],
		key: "SAVEg" | "SAVEu",
		ownerId: (ctx: Ctx) => string,
	) =>
		panels.map((panel, i) =>
			btn(
				panel.name,
				"secondary",
				key + "," + i,
				list.mode === "save"
					? (ctx) => {
							state.edit_mode = {
								kind: "confirm_overwrite",
								name: panel.name,
								last_updated: panel.last_updated,
								created_by: panel.created_by,
								save_to: ownerId(ctx),
							};
							return { state };
						}
					: open(ownerId, panel.name, list.mode),
			),
		);
	const guildPanels = listed(
		list.guild_panels ?? [],
		"SAVEg",
		(ctx) => ctx.guild!.id,
	);
	const userPanels = listed(list.user_panels, "SAVEu", (ctx) => ctx.user.id);
	const firstRow = list.mode === "save" ? 3 : 4;
	const more = (name: string) =>
		btn("…", "secondary", name, () => err(NOT_YET));
	const toHome = () => {
		state.edit_mode = { kind: "home" };
		return { state };
	};
	const lastSave = state.last_saved_as;

	return {
		content: "​",
		rows: [
			opening
				? [btn("+ New", "accept", "NEW", toHome)]
				: [
						btn("< Back", "primary", "BACK", toHome),
						...(lastSave
							? [
									inert("Last Save:", "secondary", true),
									inert(
										lastSave.to === "user"
											? "Yourself"
											: "Server",
										"secondary",
										true,
									),
									inert(lastSave.name, "secondary", true),
									btn(
										"🖫 Save",
										"accept",
										"SAVE_AUTO",
										(ctx) =>
											save(
												state,
												lastSave.to === "user"
													? ctx.user.id
													: ctx.guild!.id,
												lastSave.name,
												ctx,
											),
									),
								]
							: []),
					],
			[
				inert("Server Panels:", "secondary", true),
				...(list.guild_panels
					? [
							...(list.mode === "save"
								? [
										btn(
											"🖫 Save to Server",
											"accept",
											"SAVE_SERVER",
											saveAs("guild"),
										),
									]
								: []),
							...guildPanels.splice(0, firstRow),
						]
					: [inert("You do not have permission", "deny", true)]),
			],
			// "…" follows any second row of server panels
			...(guildPanels.length > 0
				? [[...guildPanels.splice(0, 4), more("SAVEg_more")]]
				: []),
			[
				inert("Your Panels:", "secondary", true),
				...(list.mode === "save"
					? [
							btn(
								"🖫 Save for Yourself",
								"accept",
								"SAVE_YOU",
								saveAs("author"),
							),
						]
					: []),
				...userPanels.splice(0, firstRow),
			],
			...(userPanels.length > 0
				? [
						[
							...userPanels.splice(0, 4),
							...(userPanels.length >= 7
								? [more("SAVEu_more")]
								: []),
						],
					]
				: []),
		],
	};
}

const NO_SERVER_SAVE =
	'You need permission to manage the bot to save to this server. ("manage server" permission)';

/**
 * Saves over the panel `name` of `ownerId`: the member's own, or this server's if they
 * manage the bot now (the owner comes from the stored state, which may be older than
 * their permissions, or from another server).
 */
async function save(
	state: EditorState,
	ownerId: string,
	name: string,
	ctx: Ctx,
): Promise<EditorUpdate> {
	if (
		ownerId !== ctx.user.id &&
		(ownerId !== ctx.guild!.id || !(await managesServer(ctx)))
	)
		return err(NO_SERVER_SAVE);
	const now = ctx.now();
	await overwritePanel(ownerId, name, ctx.user.id, now, savedPanel(state));
	return markSaved(
		state,
		ownerId === ctx.user.id ? "user" : "guild",
		name,
		now,
	);
}

function confirmOverwrite(
	state: EditorState,
	ask: Extract<Mode, { kind: "confirm_overwrite" }>,
): Screen {
	return {
		content:
			"Are you sure you want to overwrite `" +
			ask.name +
			"`?\n" +
			"Last edited by <@" +
			ask.created_by +
			"> " +
			(Date.now() - ask.last_updated) +
			" ms ago." +
			(ask.last_updated > state.last_saved ? "\nThis was edited" : ""),
		rows: [
			[
				btn(
					"Overwrite",
					state.last_saved === ask.last_updated ? "accept" : "deny",
					"OVERWRITE",
					(ctx) => save(state, ask.save_to, ask.name, ctx),
				),
				btn("Cancel", "primary", "CLOSE", async (ctx) => {
					state.edit_mode = await listScreen(ctx, "save");
					return { state };
				}),
			],
			[
				btn("👁 Preview This", "secondary", "PREVIEW_THIS", () =>
					err(NOT_YET),
				),
				btn("👁 Preview Saved", "secondary", "PREVIEW_OTHER", () =>
					err(NOT_YET),
				),
			],
		],
	};
}

function saved(state: EditorState): Screen {
	const lastSave = state.last_saved_as;
	return {
		content: emoji("success") + " Your panel has been saved.",
		rows: [
			...(lastSave
				? [
						[
							inert("Last Save:", "secondary", true),
							inert(
								lastSave.to === "user" ? "Yourself" : "Server",
								"secondary",
								true,
							),
							inert(lastSave.name, "secondary", true),
						],
					]
				: []),
			...(lastSave?.to === "guild"
				? [
						[
							btn(
								"Add server command",
								"primary",
								"ADDSERVERCMD",
								{
									text: {
										value: "",
										submit: (name, ctx) =>
											addServerCommand(
												ctx,
												name,
												lastSave.name,
											),
									},
								},
							),
						],
					]
				: []),
			[
				btn("Send", "primary", "SEND", (ctx) => {
					const shown = panelMessage(ctx, savedPanel(state), "send");
					return "error" in shown
						? err(shown.error)
						: { response: update(shown.message) };
				}),
				btn("× Close", "deny", "CLOSE", () => {
					state.edit_mode = { kind: "close" };
					return { state };
				}),
				btn("Keep Editing", "secondary", "CONTINUE", () => {
					state.edit_mode = { kind: "home" };
					return { state };
				}),
			],
		],
	};
}

/** A custom command that sends the server's panel `panelName`. */
async function addServerCommand(
	ctx: Ctx,
	typed: string,
	panelName: string,
): Promise<EditorUpdate> {
	const name = typed.toLocaleLowerCase();
	if (!name.trim()) return err("no command name");
	if (!(await managesServer(ctx))) return err("you don't have permission");
	const tag = tagged(ctx);
	const outcome = await updateCustomCommands(ctx.guild!.id, (commands) => {
		if (ownGet(commands, name) !== undefined) return "exists";
		if (isPrototypeKey(name)) return "reserved";
		if (ctx.docs.commandPath(name) !== undefined) return "built in";
		commands[name] = { type: "sendpanel", guild_command_name: panelName };
		return "added";
	});
	if (outcome === "exists")
		return err(
			await tag`That command already exists. Remove it with {Command|command remove ${name}}`,
		);
	if (outcome === "reserved")
		return err("That name is reserved. Pick a different name.");
	if (outcome === "built in")
		return err(
			"That command is already built into interpunct bot. Pick a different name.",
		);
	return hidden(
		plain(
			await tag`✓ Command created {Command|${name}}\n\nDelete it with {Command|command remove ${name}}`,
		),
	);
}

function root(
	state: EditorState,
	mode: Extract<Mode, { kind: "root" }>,
): Screen {
	/** Asks for the new button's text, then adds it at the end of row `rowIndex` (or a new row). */
	const addButton = (rowIndex: number): Act => ({
		text: {
			value: "Button",
			submit(label) {
				const bad = invalidLabel(label);
				if (bad) return err(bad);
				const row = state.rows[rowIndex] ?? [];
				if (!state.rows[rowIndex]) state.rows.push(row);
				row.push(newButton(label));
				state.edit_mode = {
					kind: "edit_button",
					btn_row: state.rows.indexOf(row),
					btn_col: row.length - 1,
				};
				return { state };
			},
		},
	});
	return {
		content: "​",
		rows: [
			...state.rows
				.filter((_, i) => mode.show_last || i < 4)
				.map((row, r) => [
					...row.map((b, c) =>
						previewButton(b, "EDITBTN," + r + "," + c, () => {
							state.edit_mode = {
								kind: "edit_button",
								btn_row: r,
								btn_col: c,
							};
							return { state };
						}),
					),
					...(row.length < 5
						? [btn("+", "primary", "ADDBTN," + r, addButton(r))]
						: []),
				]),
			...(mode.show_last
				? []
				: [
						[
							state.rows.length < 5
								? btn(
										state.rows.length === 0 ? "+" : "+ Row",
										"primary",
										"ADDROW",
										addButton(state.rows.length),
									)
								: btn(
										"Show Last Line",
										"secondary",
										"SHOWLAST",
										() => {
											state.edit_mode = {
												kind: "root",
												show_last: true,
											};
											return { state };
										},
									),
							btn("🖫 Save", "accept", "ROOT", () => {
								state.edit_mode = { kind: "home" };
								return { state };
							}),
						],
					]),
		],
	};
}

/** The button being edited, and where it is. */
function editedButton(
	state: EditorState,
	at: { btn_row: number; btn_col: number },
): PanelButton {
	// edit_mode only points at an existing button: removing one leaves that mode
	return state.rows[at.btn_row]![at.btn_col]!;
}

const ACTIONS = [
	["Nothing", "nothing"],
	["Role", "role"],
	["Link", "link"],
] as const;

function editButton(
	state: EditorState,
	at: Extract<Mode, { kind: "edit_button" }>,
): Screen {
	const b = editedButton(state, at);
	const setText: Act = {
		text: {
			value: b.label,
			submit(label) {
				const bad = invalidLabel(label);
				if (bad) return err(bad);
				b.label = label;
				return { state };
			},
		},
	};
	return {
		content: "​",
		rows: [
			[
				inert("Preview:", "secondary", true),
				previewButton(b, "PREVIEW_CLICK", () =>
					hidden(
						plain("When you click this button, " + b.action.kind),
					),
				),
			],
			[
				inert("Label:", "secondary", true),
				btn("Set Text", "secondary", "SET_TEXT", setText),
				...(b.label
					? [
							btn("Clear Text", "secondary", "CLR_TEXT", () => {
								b.label = "";
								return { state };
							}),
						]
					: []),
				btn("Set Emoji", "secondary", "SET_EMOJI", {
					ask: {
						title: "Button emoji",
						items: [
							labelled({
								label: "Emoji",
								description:
									"An emoji from a server, or its ID",
								key: "emoji",
								input: textInput({ maxLength: 100 }),
							}),
						],
					},
					submit(ctx) {
						const ids = (ctx.input?.text("emoji") ?? "").match(
							/[0-9]{14,32}/g,
						);
						if (ids?.length !== 1)
							return err(
								"Give one emoji from a server, or its ID.",
							);
						b.emoji = ids[0];
						return {
							state,
							response: reply(
								raw(
									"✓ Set.\n" +
										emoji("warning") +
										" The emoji will only display when you preview or send this panel due to Discord API issues.",
								),
								{ visibility: "private" },
							),
						};
					},
				}),
				...(b.emoji
					? [
							btn("Clear Emoji", "secondary", "CLR_EMOJI", () => {
								b.emoji = undefined;
								return { state };
							}),
						]
					: []),
			],
			[
				inert("Color:", "secondary", true),
				...(b.action.kind === "link"
					? [inert("Not allowed on links", "secondary", true)]
					: (
							[
								["Blurple", "primary"],
								["Gray", "secondary"],
								["Green", "accept"],
								["Red", "deny"],
							] as const
						).map(([label, color]) =>
							btn(
								label,
								b.color === color ? "primary" : "secondary",
								"SETCOL," + color,
								() => {
									b.color = color;
									return { state };
								},
							),
						)),
			],
			[
				inert("Action:", "secondary", true),
				...ACTIONS.map(([label, kind]) =>
					btn(
						label,
						b.action.kind === kind ? "primary" : "secondary",
						"ACTION," + kind,
						kind === "link"
							? {
									text: {
										value:
											b.action.kind === "link"
												? (b.action.url ?? "")
												: "",
										submit(url) {
											const bad = invalidURL(url);
											if (bad) return err(bad);
											b.action = { kind: "link", url };
											return { state };
										},
									},
								}
							: () => {
									switchAction(b, kind);
									if (kind !== "nothing")
										state.edit_mode = {
											...at,
											kind: "edit_action",
										};
									return { state };
								},
					),
				),
				btn("▸ More", "secondary", "ACTION_more", () => err(NOT_YET)),
			],
			[
				btn("🖫 Save", "accept", "SAVE", () => {
					state.edit_mode = { kind: "root" };
					return { state };
				}),
				btn("🗑 Delete", "deny", "DELETE", () => {
					// edit_mode only points at an existing button
					const row = state.rows[at.btn_row]!;
					row.splice(at.btn_col, 1);
					if (row.length === 0) state.rows.splice(at.btn_row, 1);
					state.edit_mode = { kind: "root" };
					return { state };
				}),
			],
		],
	};
}

/** Changes a button's action kind, keeping the other fields (switching back restores them). */
function switchAction(b: PanelButton, kind: "nothing" | "role" | "link") {
	b.action = { ...b.action, kind };
}

function editAction(
	state: EditorState,
	at: Extract<Mode, { kind: "edit_action" }>,
): Screen {
	const b = editedButton(state, at);
	const action = b.action;
	let config: EditorButton[][];
	if (action.kind === "link") config = [[inert("never", "secondary", true)]];
	else if (action.kind === "role")
		config = [
			[
				inert("Role:", "secondary", true),
				...(action.role_id
					? [
							btn(
								"@" + action.role_name,
								"secondary",
								"SHOW_ROLE",
								() =>
									hidden(plain("<@&" + action.role_id + ">")),
								{ anyone: true },
							),
						]
					: []),
				btn(
					"🖉 Edit",
					action.role_id ? "secondary" : "primary",
					"SET_ROLE",
					{
						ask: {
							title: "Button role",
							items: [
								labelled({
									label: "Role",
									description:
										"The role the button gives and takes away",
									key: "role",
									input: selectInput({ type: "roleSelect" }),
								}),
							],
						},
						submit(ctx) {
							const [id] = ctx.input?.chosen("role") ?? [];
							const role =
								id && ctx.guilds.role(ctx.guild!.id, id);
							if (!role || role.id === ctx.guild!.id)
								return err("Choose a role from this server.");
							if (canManageRole(ctx, role.id, "runner") !== true)
								return err(
									`You do not have permission to give people <@&${role.id}>.\nYou need permission to Manage Roles and your highest role must be above <@&${role.id}>.`,
								);
							if (canManageRole(ctx, role.id, "bot") !== true)
								return err(
									`I do not have permission to give people <@&${role.id}>.\nI need permission to Manage Roles and my highest role must be above <@&${role.id}>.`,
								);
							b.action = {
								...action,
								role_id: role.id,
								role_name: role.name,
							};
							return { state };
						},
					},
				),
			],
		];
	else config = [[inert("Nothing to configure.", "secondary", true)]];
	return {
		content: "​",
		rows: [
			[
				btn("🖫 Save", "accept", "BACK", () => {
					state.edit_mode = { ...at, kind: "edit_button" };
					return { state };
				}),
				...ACTIONS.map(([label, kind]) =>
					btn(
						label,
						b.action.kind === kind ? "primary" : "secondary",
						"ACTION," + kind,
						() => {
							switchAction(b, kind);
							return { state };
						},
					),
				),
				btn("▸ More", "secondary", "ACTION_more", () => err(NOT_YET)),
			],
			...config,
		],
	};
}
