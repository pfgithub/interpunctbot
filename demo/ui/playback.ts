// Playing a flow step as a user would do it: a mouse cursor moves to what the step acts
// on and clicks it, menus open where a user would open them, text is typed into the side's
// chat box or the open form. Only looks: the server runs the step itself once the
// animation is over (or skipped). Every wait ends at once when the animation is aborted
// (Next step during an animation finishes it; acting by hand takes over and drops it).

import type { Step, WorldOverwrite } from "../flow/flow.ts";
import {
	allComponents,
	COMPONENT,
	findButton,
	findSelect,
	messageTranscript,
	type Names,
	type ViewMessage,
} from "../flow/view.ts";
import { escapeHtml } from "./markdown.ts";

/** What the animation needs to know about the side it plays on. */
export type Stage = {
	side: number;
	/** the messages the step's user sees in its channel, oldest first */
	messages: ViewMessage[];
	names: Names;
	signal: AbortSignal;
	/** how a slash option's value shows ("#" before a channel's name, "@" a user's) */
	optionPrefix?: (slash: string, option: string) => string;
	/** the slash commands as the command list shows them: "ticket", "command add", … */
	commands: { name: string; description: string }[];
	/** open what clicking an element opens on the page, and return it */
	ui: {
		/** a message's select menu: its dropdown */
		selectMenu(el: HTMLElement): HTMLElement | null;
		/** Add Reaction: the emoji picker */
		reactionPicker(el: HTMLElement): HTMLElement | null;
		/** a right-click on a message: its context menu */
		messageMenu(msg: HTMLElement, x: number, y: number): HTMLElement | null;
		/** closes any of those */
		close(): void;
	};
	/** the channel's element in the sidebar, by the step's channel name */
	channelEl?: (name: string) => HTMLElement | null;
};

const MOVE_MS = 450;
const CLICK_MS = 160;
/** a long text is typed faster, so typing never takes much longer than this */
const TYPE_MS = 1400;
const CHAR_MS = 32;

export function wait(ms: number, signal: AbortSignal): Promise<void> {
	if (signal.aborted) return Promise.resolve();
	return new Promise((resolve) => {
		const t = setTimeout(resolve, ms);
		signal.addEventListener(
			"abort",
			() => {
				clearTimeout(t);
				resolve();
			},
			{ once: true },
		);
	});
}

function cursor(): HTMLElement {
	let c = document.getElementById("cursor");
	if (!c) {
		c = document.createElement("div");
		c.id = "cursor";
		c.innerHTML =
			'<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 2l14 11.5-6.6.6 3.9 7.4-2.8 1.5-3.9-7.5L5 20z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="cursor-key"></span>';
		c.style.transform = `translate(${innerWidth / 2}px, ${innerHeight / 2}px)`;
		document.body.append(c);
	}
	c.hidden = false;
	return c;
}

/** Where the cursor points on `el`: its middle, or near its left for a wide one. */
function spot(el: Element): { x: number; y: number } {
	const r = el.getBoundingClientRect();
	return { x: r.left + Math.min(r.width / 2, 40), y: r.top + r.height / 2 };
}

/** Moves the cursor onto `el` (scrolled into view first), or to a point. */
export async function moveTo(
	el: Element | { x: number; y: number },
	signal: AbortSignal,
): Promise<{ x: number; y: number }> {
	if (el instanceof Element) el.scrollIntoView({ block: "nearest" });
	const p = el instanceof Element ? spot(el) : el;
	const c = cursor();
	c.style.transition = signal.aborted
		? "none"
		: `transform ${MOVE_MS}ms ease`;
	c.style.transform = `translate(${p.x}px, ${p.y}px)`;
	await wait(MOVE_MS + 30, signal);
	return p;
}

/** Moves onto `el` and clicks it (only the look of a click: nothing is dispatched). */
export async function click(
	el: Element,
	signal: AbortSignal,
	opts: { right?: boolean } = {},
): Promise<{ x: number; y: number }> {
	const p = await moveTo(el, signal);
	const c = cursor();
	c.classList.add("down");
	c.classList.toggle("right", !!opts.right);
	el.classList.add("pressed");
	await wait(CLICK_MS, signal);
	c.classList.remove("down", "right");
	el.classList.remove("pressed");
	return p;
}

/** A key cap next to the cursor ("Enter"), for a key press. */
async function press(key: string, signal: AbortSignal): Promise<void> {
	const c = cursor();
	const cap = c.querySelector<HTMLElement>(".cursor-key")!;
	cap.textContent = key;
	c.classList.add("key");
	await wait(500, signal);
	c.classList.remove("key");
}

/** Types `text` with `show(partial)` for each step of the way. */
async function type(
	text: string,
	show: (partial: string) => void,
	signal: AbortSignal,
): Promise<void> {
	const chars = [...text];
	const per = Math.min(CHAR_MS, TYPE_MS / Math.max(chars.length, 1));
	// several characters a frame when it's fast
	const each = Math.max(1, Math.round(16 / per));
	for (let i = 0; i < chars.length && !signal.aborted; i += each) {
		show(chars.slice(0, i + each).join(""));
		await wait(per * each, signal);
	}
	show(text);
}

/**
 * A flow text's templates as the user would type them and the transcript shows them:
 * `{#welcome}` is #welcome, `{member}` @member, `{member.id}` their id.
 */
export function typed(text: string, names: Names = {}): string {
	const idOf = (kind: string, name: string) =>
		Object.entries(names).find(
			([, n]) => n.kind === kind && n.name === name,
		)?.[0];
	return text.replace(
		/\{([#@]?)([^{}]+?)(\.id)?\}|\{:(\w+):\}/g,
		(all, sigil: string, name: string, id: string, emoji: string) => {
			if (emoji) return `:${emoji}:`;
			const kind =
				sigil === "#" ? "channel" : sigil === "@" ? "role" : "user";
			if (id) return idOf(kind, name) ?? all;
			if (sigil) return sigil + name;
			return idOf("user", name) ? `@${name}` : all;
		},
	);
}

/** The side's chat box, as the animation shows it. */
function chatBox(side: number): HTMLElement | null {
	return document.getElementById(`pane-fake-${side}`);
}

/** The side's layer for things drawn over its pane (dialogs, notes). */
function fxLayer(side: number): HTMLElement | null {
	return document.getElementById(`pane-fx-${side}`);
}

/** The message a step acts on, as the runner picks it (runner.ts `pick`). */
function pick(
	stage: Stage,
	ref: { from?: string; contains?: string; last?: number } | undefined,
	has: (m: ViewMessage) => boolean,
): ViewMessage | undefined {
	const list = [...stage.messages].reverse().filter((m) => {
		if (ref?.from === "bot" && !m.author.bot) return false;
		if (ref?.from && ref.from !== "bot" && m.author.name !== ref.from)
			return false;
		if (
			ref?.contains &&
			!messageTranscript(m, stage.names).includes(
				typed(ref.contains, stage.names),
			)
		)
			return false;
		return true;
	});
	const m =
		ref?.last !== undefined ? list[ref.last - 1] : list.find((v) => has(v));
	return m && has(m) ? m : undefined;
}

function messageEl(stage: Stage, m: ViewMessage): HTMLElement | null {
	return document.querySelector<HTMLElement>(
		`#pane-${stage.side} .msg[data-id="${CSS.escape(m.id)}"]`,
	);
}

/** A slash command and its options as the chat box shows them. */
export function slashHtml(
	head: string,
	options: [string, string][],
	partial?: string,
): string {
	return `<span class="slash-cmd">${escapeHtml(head)}</span>${options
		.map(
			([name, v], i) =>
				`<span class="slash-opt"><b>${escapeHtml(name)}</b>${escapeHtml(
					i === options.length - 1 && partial !== undefined
						? partial
						: v,
				)}</span>`,
		)
		.join("")}`;
}

/** A slash step's options as they are typed: "#" before a channel, "@" before a user. */
export function slashOptions(
	step: { slash: string; options?: Record<string, unknown> },
	names: Names,
	optionPrefix?: Stage["optionPrefix"],
): [string, string][] {
	return Object.entries(step.options ?? {}).map(([name, value]) => {
		const raw = typed(String(value), names);
		const prefix = optionPrefix?.(step.slash, name) ?? "";
		return [name, raw.startsWith(prefix) ? raw : prefix + raw];
	});
}

/** Plays `step` on the stage's side. Resolves when done, or at once once aborted. */
export async function animate(step: Step, stage: Stage): Promise<void> {
	const s = step as Record<string, any>;
	const { signal } = stage;
	if ("send" in s || "slash" in s) return typeInChatBox(s, stage);
	if ("enter" in s) {
		const box = chatBox(stage.side);
		if (!box) return;
		await moveTo(box, signal);
		box.classList.add("typing");
		await press("Enter ⏎", signal);
		box.classList.add("sending");
		return;
	}
	if ("click" in s) return clickButton(s, stage);
	if ("select" in s) return chooseInSelect(s, stage);
	if ("submit" in s) return fillForm(s, stage);
	if ("react" in s) return react(s, stage);
	if ("menu" in s) return messageCommand(s, stage);
	if ("createChannel" in s) return createChannel(s.createChannel, stage);
	if ("editPermissions" in s)
		return editPermissions(s.editPermissions, stage);
	if ("expect" in s) {
		// the check looks at the newest message, or the channel list
		const last = stage.messages.at(-1);
		const el = s.expect.last && last ? messageEl(stage, last) : null;
		const target =
			el ??
			(s.expect.channel ? stage.channelEl?.(s.expect.channel) : null);
		if (target) await moveTo(target, signal);
		return;
	}
}

async function typeInChatBox(s: Record<string, any>, stage: Stage) {
	const { signal } = stage;
	const box = chatBox(stage.side);
	if (!box) return;
	await click(box, signal);
	box.classList.add("typing");
	box.textContent = "";
	if ("send" in s)
		await type(
			typed(s.send as string, stage.names),
			(t) => (box.textContent = t),
			signal,
		);
	else {
		// "/", the command list filters as the name is typed, and the user picks the command
		const path = (s.slash as string).replace(/^\//, "");
		const word = path.split(/\s+/)[0]!;
		const list = document.createElement("div");
		list.className = "anim-suggestions";
		box.parentElement!.append(list);
		const show = (t: string) => {
			box.innerHTML = `<span class="slash-typed">${escapeHtml(t)}</span>`;
			const prefix = t.slice(1).toLowerCase();
			list.innerHTML = stage.commands
				.filter((c) => c.name.startsWith(prefix))
				.slice(0, 8)
				.map(
					(c) =>
						`<div class="suggestion" data-name="${escapeHtml(c.name)}"><b>/${escapeHtml(c.name)}</b><span>${escapeHtml(c.description)}</span></div>`,
				)
				.join("");
		};
		try {
			await type(`/${word}`, show, signal);
			await wait(250, signal);
			const row = list.querySelector(`[data-name="${CSS.escape(path)}"]`);
			if (row) await click(row, signal);
		} finally {
			list.remove();
		}
		const opts = slashOptions(
			s as { slash: string; options?: Record<string, unknown> },
			stage.names,
			stage.optionPrefix,
		);
		box.innerHTML = slashHtml(`/${path}`, []);
		for (let i = 0; i < opts.length; i++) {
			await type(
				opts[i]![1],
				(t) =>
					(box.innerHTML = slashHtml(
						`/${path}`,
						opts.slice(0, i + 1),
						t,
					)),
				signal,
			);
		}
	}
	await wait(250, signal);
	if (s.draft) return;
	await press("Enter ⏎", signal);
	box.classList.add("sending");
}

async function clickButton(s: Record<string, any>, stage: Stage) {
	const label = s.click as string | number;
	const buttonsOf = (v: ViewMessage) =>
		allComponents(v.components).filter((c) => c.type === COMPONENT.BUTTON);
	const m = pick(stage, s.on, (v) =>
		typeof label === "number"
			? buttonsOf(v).length >= label
			: !!findButton(v, label),
	);
	if (!m) return;
	const index =
		typeof label === "number"
			? label
			: buttonsOf(m).indexOf(findButton(m, label)!) + 1;
	const el = messageEl(stage, m)?.querySelector(
		`[data-act="click"][data-index="${index}"]`,
	);
	if (el) await click(el, stage.signal);
}

async function chooseInSelect(s: Record<string, any>, stage: Stage) {
	const { signal } = stage;
	const m = pick(stage, s.on, (v) => !!findSelect(v, s.placeholder));
	const sel = m && findSelect(m, s.placeholder);
	if (!m || !sel) return;
	const el = messageEl(stage, m)?.querySelector<HTMLElement>(
		`[data-act="open-select"][data-custom-id="${CSS.escape(sel.custom_id ?? "")}"]`,
	);
	if (!el) return;
	await click(el, signal);
	const menu = stage.ui.selectMenu(el);
	if (!menu) return;
	// the dropdown names options by label (users, roles and channels by name)
	const label = (v: string) =>
		((sel.options ?? []).find((o) => o.value === v)?.label ?? v).replace(
			/^[@#]/,
			"",
		);
	const wanted = (s.select as string[]).map((v) =>
		label(typed(v, stage.names)),
	);
	try {
		await wait(250, signal);
		const options = [...menu.querySelectorAll<HTMLElement>("label.option")];
		const valueOf = (o: HTMLElement) =>
			o.querySelector<HTMLElement>("[data-value]")?.dataset.value ?? "";
		const many = !!menu.querySelector("[data-act=choose-many]");
		for (const o of options) {
			const box = o.querySelector<HTMLInputElement>("input");
			const on = wanted.includes(valueOf(o));
			// a multi-select shows what's chosen now ticked: click those that change
			if (many ? box?.checked === on : !on) continue;
			await click(o, signal);
			if (box) box.checked = on;
			else o.classList.add("chosen");
		}
		const choose = menu.querySelector("[data-act=choose-many]");
		if (choose) await click(choose, signal);
		await wait(150, signal);
	} finally {
		stage.ui.close();
	}
	const shown = el.querySelector("span");
	if (shown) shown.textContent = wanted.join(", ");
}

/** A form's fields for a step's key: by label (its name) or custom_id. */
function formFields(form: HTMLElement, key: string) {
	return [
		...form.querySelectorAll<
			HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
		>("[name]"),
	].filter(
		(f) =>
			f.name === key ||
			f.closest<HTMLElement>(".field")?.dataset.customId === key,
	);
}

/** Puts an answer in a form's field as it shows once chosen (no animation). */
export function setField(form: HTMLElement, key: string, value: unknown): void {
	const wanted = [value].flat().map(String);
	for (const f of formFields(form, key)) {
		if (f instanceof HTMLSelectElement)
			for (const o of f.options) o.selected = wanted.includes(o.value);
		else if (f instanceof HTMLInputElement && f.type === "checkbox")
			f.checked =
				Number(f.dataset.type) === COMPONENT.CHECKBOX
					? value === true || value === "true"
					: wanted.includes(f.value);
		else if (f instanceof HTMLInputElement && f.type === "radio")
			f.checked = wanted.includes(f.value);
		else f.value = wanted.join(", ");
	}
}

async function fillForm(s: Record<string, any>, stage: Stage) {
	const { signal } = stage;
	const form = document.querySelector<HTMLFormElement>(
		`#pane-modal-${stage.side} form.modal`,
	);
	if (!form) return;
	for (const [key, value] of Object.entries(
		s.submit as Record<string, unknown>,
	)) {
		const fields = formFields(form, key);
		const field = fields[0];
		if (!field) continue;
		const wanted = [value]
			.flat()
			.map((v) => typed(String(v), stage.names).replace(/^[@#]/, ""));
		if (field instanceof HTMLSelectElement) {
			await click(field, signal);
			await dropdown(field, wanted, signal);
		} else if (
			field instanceof HTMLInputElement &&
			field.type === "radio"
		) {
			const r = fields.find((f) => wanted.includes(f.value));
			if (r) {
				await click(r.closest("label") ?? r, signal);
				(r as HTMLInputElement).checked = true;
			}
		} else if (
			field instanceof HTMLInputElement &&
			field.type === "checkbox"
		) {
			// a single checkbox, or a group of them: click the ones that change
			const single = Number(field.dataset.type) === COMPONENT.CHECKBOX;
			for (const f of fields as HTMLInputElement[]) {
				const on = single
					? value === true || value === "true"
					: wanted.includes(f.value);
				if (f.checked === on) continue;
				await click(f.closest("label") ?? f, signal);
				f.checked = on;
			}
		} else {
			const text = [value]
				.flat()
				.map((v) => typed(String(v), stage.names))
				.join(", ");
			await click(field, signal);
			if (field.value === text) continue;
			// what's there is selected, then typed over
			if (field.value) {
				field.focus();
				field.select();
				await wait(350, signal);
			}
			await type(text, (t) => (field.value = t), signal);
			field.blur();
		}
	}
	if (s.draft) return;
	const submit = form.querySelector('button[type="submit"]');
	if (submit) await click(submit, signal);
}

/** A form's select opened: its options listed under it, and the wanted ones clicked. */
async function dropdown(
	field: HTMLSelectElement,
	wanted: string[],
	signal: AbortSignal,
): Promise<void> {
	const list = document.createElement("div");
	list.className = "anim-dropdown";
	const r = field.getBoundingClientRect();
	list.style.left = `${r.left}px`;
	list.style.top = `${r.bottom + 2}px`;
	list.style.width = `${r.width}px`;
	list.innerHTML = [...field.options]
		.filter((o) => o.value !== "")
		.map(
			(o) =>
				`<div class="option${o.selected ? " chosen" : ""}" data-value="${escapeHtml(o.value)}">${escapeHtml(o.text)}</div>`,
		)
		.join("");
	document.body.append(list);
	try {
		await wait(200, signal);
		for (const o of list.querySelectorAll<HTMLElement>(".option")) {
			const on = wanted.includes(o.dataset.value!);
			if (on === o.classList.contains("chosen")) continue;
			// a single select loses its choice by choosing another
			if (!on && !field.multiple) continue;
			await click(o, signal);
			if (!field.multiple)
				for (const x of list.querySelectorAll(".chosen"))
					x.classList.remove("chosen");
			o.classList.toggle("chosen", on);
		}
		for (const o of field.options) o.selected = wanted.includes(o.value);
		await wait(200, signal);
	} finally {
		list.remove();
	}
}

async function react(s: Record<string, any>, stage: Stage) {
	const { signal } = stage;
	const m = pick(stage, s.on, (v) => !v.ephemeralFor);
	const el = m && messageEl(stage, m);
	if (!el) return;
	const emoji = s.react as string;
	const find = (root: Element, sel: string) =>
		[...root.querySelectorAll<HTMLElement>(sel)].find(
			(b) => b.dataset.emoji === emoji,
		);
	// a reaction already under the message: clicking it adds yours
	const existing = find(el, ".reaction[data-act=react]");
	if (existing) {
		await click(existing, signal);
		return;
	}
	// hovering the message shows its bar: a quick reaction, or Add Reaction and the picker
	await moveTo(el.querySelector(".msg-body") ?? el, signal);
	el.classList.add("hover");
	try {
		const quick = find(el, ".msg-tools [data-act=react]");
		if (quick) {
			await click(quick, signal);
			return;
		}
		const add = el.querySelector<HTMLElement>("[data-act=add-reaction]");
		if (!add) return;
		await click(add, signal);
		const picker = stage.ui.reactionPicker(add);
		if (!picker) return;
		await wait(250, signal);
		const b = find(picker, "[data-emoji]");
		if (b) await click(b, signal);
	} finally {
		stage.ui.close();
		el.classList.remove("hover");
	}
}

/** Right-click the message, Apps, then the command. */
async function messageCommand(s: Record<string, any>, stage: Stage) {
	const { signal } = stage;
	const m = pick(stage, s.on, (v) => !v.ephemeralFor);
	const el = m && messageEl(stage, m);
	if (!el) return;
	const at = await click(el.querySelector(".msg-body") ?? el, signal, {
		right: true,
	});
	const menu = stage.ui.messageMenu(el, at.x, at.y);
	if (!menu) return;
	try {
		await wait(300, signal);
		const apps = menu.querySelector<HTMLElement>("[data-sub=apps]");
		if (!apps) return;
		await moveTo(apps, signal);
		apps.classList.add("open");
		await wait(300, signal);
		const cmd = [...apps.querySelectorAll<HTMLElement>("[data-cmd]")].find(
			(b) => b.dataset.cmd === s.menu,
		);
		if (cmd) await click(cmd, signal);
	} finally {
		stage.ui.close();
	}
}

// ---------------------------------------------------------------- Discord's own settings

/** A dialog over the side's pane, for what the user does in Discord's own settings. */
function dialog(stage: Stage, html: string): HTMLElement | null {
	const layer = fxLayer(stage.side);
	if (!layer) return null;
	layer.innerHTML = `<div class="fx-dialog">${html}</div>`;
	layer.hidden = false;
	return layer.querySelector<HTMLElement>(".fx-dialog");
}

function closeDialog(stage: Stage): void {
	const layer = fxLayer(stage.side);
	if (!layer) return;
	layer.innerHTML = "";
	layer.hidden = true;
}

/** A small menu at a point (the server name's menu, a channel's context menu). */
function smallMenu(at: { x: number; y: number }, items: string[]): HTMLElement {
	const menu = document.createElement("div");
	menu.className = "context-menu anim-menu";
	menu.style.left = `${at.x}px`;
	menu.style.top = `${at.y + 12}px`;
	menu.innerHTML = items
		.map(
			(i) =>
				`<div class="menu-item" data-item="${escapeHtml(i)}">${escapeHtml(i)}</div>`,
		)
		.join("");
	document.body.append(menu);
	return menu;
}

const PERM_LABELS = new Map(
	Object.entries({
		ViewChannel: "View Channel",
		SendMessages: "Send Messages",
		ReadMessageHistory: "Read Message History",
		ManageChannels: "Manage Channel",
		ManageMessages: "Manage Messages",
		ManageRoles: "Manage Permissions",
		MentionEveryone: "Mention @everyone",
	}),
);
const permLabel = (p: string) =>
	PERM_LABELS.get(p) ?? p.replace(/([a-z])([A-Z])/g, "$1 $2");

/** Each overwrite's permissions as rows of toggles, all neutral (the animation sets them). */
function overwriteRows(list: WorldOverwrite[]): string {
	return list
		.map(
			(o) =>
				`<div class="perm-target"><div class="perm-who">${escapeHtml(o.for === "@bot" ? "inter·punct" : o.for)}</div>${[
					...(o.allow ?? []).map((p) => [p, "allow"] as const),
					...(o.deny ?? []).map((p) => [p, "deny"] as const),
				]
					.map(
						([p, how]) =>
							`<div class="perm-row"><span>${escapeHtml(permLabel(p))}</span><span class="perm-toggle" data-how="${how}"><b class="deny">✕</b><b class="neutral">/</b><b class="allow">✓</b></span></div>`,
					)
					.join("")}</div>`,
		)
		.join("");
}

async function setToggles(dlg: HTMLElement, signal: AbortSignal) {
	for (const t of dlg.querySelectorAll<HTMLElement>(".perm-toggle")) {
		await click(t.querySelector(`b.${t.dataset.how}`)!, signal);
		t.dataset.set = t.dataset.how;
	}
}

async function createChannel(
	c: {
		name: string;
		type?: string;
		parent?: string;
		overwrites?: WorldOverwrite[];
	},
	stage: Stage,
) {
	const { signal } = stage;
	const category = c.type === "category";
	const what = category ? "Create Category" : "Create Channel";
	// the server name's menu
	const head = document.getElementById("guild-name");
	if (head) {
		const at = await click(head, signal);
		const menu = smallMenu(
			{ x: at.x, y: head.getBoundingClientRect().bottom - 8 },
			[
				"Server Settings",
				"Create Channel",
				"Create Category",
				"Invite People",
			],
		);
		try {
			await wait(300, signal);
			const item = menu.querySelector(`[data-item="${what}"]`);
			if (item) await click(item, signal);
		} finally {
			menu.remove();
		}
	}
	const dlg = dialog(
		stage,
		`<div class="fx-title">${what}</div>${c.parent ? `<div class="fx-sub">in ${escapeHtml(c.parent)}</div>` : ""}${
			category
				? ""
				: `<div class="fx-label">Channel type</div><div class="fx-choices"><div class="fx-choice" data-type="text"># Text</div><div class="fx-choice" data-type="announcement">📢 Announcement</div></div>`
		}<div class="fx-label">${category ? "Category" : "Channel"} name</div><div class="fx-input" data-input="name"></div>${
			c.overwrites?.length
				? `<div class="fx-label">Private ${category ? "category" : "channel"}: who can see it</div><div class="perms">${overwriteRows(c.overwrites)}</div>`
				: ""
		}<div class="fx-foot"><span class="btn btn-plain">Cancel</span><span class="btn btn-primary" data-fx="ok">${what}</span></div>`,
	);
	if (!dlg) return;
	try {
		await wait(250, signal);
		if (!category) {
			const choice = dlg.querySelector<HTMLElement>(
				`[data-type="${c.type ?? "text"}"]`,
			);
			if (choice) {
				await click(choice, signal);
				choice.classList.add("chosen");
			}
		}
		const input = dlg.querySelector<HTMLElement>("[data-input=name]")!;
		await click(input, signal);
		await type(c.name, (t) => (input.textContent = t), signal);
		await setToggles(dlg, signal);
		await click(dlg.querySelector("[data-fx=ok]")!, signal);
	} finally {
		closeDialog(stage);
	}
}

async function editPermissions(
	e: { channel: string; overwrites: WorldOverwrite[] },
	stage: Stage,
) {
	const { signal } = stage;
	// right-click the channel (or category), Edit Channel
	const item = stage.channelEl?.(e.channel);
	const kind = item?.classList.contains("category") ? "Category" : "Channel";
	if (item) {
		const at = await click(item, signal, { right: true });
		const menu = smallMenu(at, [
			"Mark As Read",
			`Edit ${kind}`,
			`Duplicate ${kind}`,
			`Delete ${kind}`,
		]);
		try {
			await wait(300, signal);
			const edit = menu.querySelector(`[data-item="Edit ${kind}"]`);
			if (edit) await click(edit, signal);
		} finally {
			menu.remove();
		}
	}
	const dlg = dialog(
		stage,
		`<div class="fx-title">${kind === "Channel" ? "#" : ""}${escapeHtml(e.channel)} · Permissions</div><div class="fx-sub">✓ allowed, ✕ denied, / as the server's roles say</div><div class="perms">${overwriteRows(e.overwrites)}</div><div class="fx-foot"><span class="btn btn-plain">Reset</span><span class="btn btn-primary" data-fx="ok">Save Changes</span></div>`,
	);
	if (!dlg) return;
	try {
		await wait(250, signal);
		await setToggles(dlg, signal);
		await click(dlg.querySelector("[data-fx=ok]")!, signal);
	} finally {
		closeDialog(stage);
	}
}

// ---------------------------------------------------------------- around the step

/** What shows over the side's pane while the step runs (a pause's clock); returns its removal. */
export function whileRunning(step: Step, side: number): () => void {
	const s = step as Record<string, any>;
	const layer = fxLayer(side);
	if (!layer || !("pause" in s)) return () => {};
	const ms = Number(s.pause);
	layer.innerHTML = `<div class="fx-note"><span>⏱ ${ms >= 1000 ? `${Math.round(ms / 100) / 10} s` : `${ms} ms`} later…</span><div class="fx-bar"><div style="animation-duration:${ms}ms"></div></div></div>`;
	layer.hidden = false;
	return () => {
		layer.innerHTML = "";
		layer.hidden = true;
	};
}

/** What shows once a step ran: a check's result on what it checked, who joined or left. */
export function afterRun(step: Step, side: number, ok: boolean): void {
	const s = step as Record<string, any>;
	if ("expect" in s) {
		const msgs = document.querySelectorAll<HTMLElement>(
			`#pane-${side} .msg`,
		);
		const target = s.expect.last
			? msgs[msgs.length - 1]
			: document.querySelector<HTMLElement>("#channels .channel.active");
		target?.classList.add("checked", ok ? "check-ok" : "check-fail");
		target?.setAttribute(
			"data-check",
			ok ? "✓ check passed" : "✗ check failed",
		);
	}
	if ("nothing" in s) {
		// nothing happens on this side: say why
		const layer = fxLayer(side);
		if (layer) {
			layer.innerHTML = `<div class="fx-note">${escapeHtml(String(s.nothing))}</div>`;
			layer.hidden = false;
		}
	}
	if ("join" in s || "leave" in s) {
		const name = String(s.join ?? s.leave);
		const layer = fxLayer(side);
		if (layer) {
			layer.innerHTML = `<div class="fx-note">${"join" in s ? "👋" : "🚪"} ${escapeHtml(name)} ${"join" in s ? "joined" : "left"} the server</div>`;
			layer.hidden = false;
		}
		document
			.querySelector(`#users .user[data-name="${CSS.escape(name)}"]`)
			?.classList.add("flash");
	}
}

/** Removes what afterRun marked (at the next step). */
export function clearMarks(): void {
	for (const el of document.querySelectorAll(".checked"))
		el.classList.remove("checked", "check-ok", "check-fail");
	for (const el of document.querySelectorAll("#users .flash"))
		el.classList.remove("flash");
	for (const el of document.querySelectorAll<HTMLElement>(".pane-fx")) {
		el.innerHTML = "";
		el.hidden = true;
	}
}

/** Everything an animation leaves on the page: lists, menus, dialogs, the typing caret. */
export function cleanUp(): void {
	for (const el of document.querySelectorAll(
		".anim-suggestions, .anim-dropdown, .anim-menu",
	))
		el.remove();
	for (const el of document.querySelectorAll<HTMLElement>(".pane-fx")) {
		el.innerHTML = "";
		el.hidden = true;
	}
	for (const el of document.querySelectorAll(".msg.hover"))
		el.classList.remove("hover");
	for (const box of document.querySelectorAll<HTMLElement>(".fake-input"))
		box.classList.remove("typing", "sending");
	document.getElementById("cursor")?.classList.remove("down", "right", "key");
}
