// The chat box: sending a message, the slash command suggestions, and a slash command's
// option form with its autocomplete.

import { $ } from "../dom.ts";
import { optionsAt, OPTION, type OptionDef } from "../../../sim/flow/slash.ts";
import type { SideState } from "../../socket-messages.ts";
import { escapeHtml } from "../markdown.ts";
import type { PageState } from "./page-state.ts";
import { send, act } from "./server.ts";
import {
	sideAt,
	toTemplates,
	entities,
	composerSide,
	slashCommands,
} from "./state.ts";

export function renderSuggestions(ui: PageState): void {
	const text = $<HTMLInputElement>("#composer-input").value;
	const box = $("#suggestions");
	if (!text.startsWith("/") || ui.slash) {
		box.hidden = true;
		return;
	}
	const word = text.slice(1).split(/\s/)[0]!.toLowerCase();
	const list = slashCommands(ui)
		.filter((c) => c.name.startsWith(word))
		.slice(0, 12);
	box.hidden = list.length === 0;
	box.innerHTML = list
		.map(
			(c) =>
				`<button class="suggestion" data-act="pick-command" data-name="${escapeHtml(c.name)}"><b>/${escapeHtml(c.name)}</b><span>${escapeHtml(c.description ?? "")}</span></button>`,
		)
		.join("");
}

function optionInput(
	ui: PageState,
	o: OptionDef,
	value: string,
	s: SideState,
): string {
	const name = `data-option="${escapeHtml(o.name)}"`;
	const pick = (list: string[], prefix: string) =>
		`<select ${name}><option value=""></option>${list
			.map(
				(n) =>
					`<option value="${escapeHtml(n)}"${n === value ? " selected" : ""}>${prefix}${escapeHtml(n)}</option>`,
			)
			.join("")}</select>`;
	const e = entities(s);
	if (o.choices)
		return `<select ${name}><option value=""></option>${o.choices
			.map(
				(c) =>
					`<option value="${escapeHtml(c.name)}"${c.name === value ? " selected" : ""}>${escapeHtml(c.name)}</option>`,
			)
			.join("")}</select>`;
	switch (o.type) {
		case OPTION.BOOLEAN:
			return `<select ${name}><option value=""></option><option${value === "true" ? " selected" : ""}>true</option><option${value === "false" ? " selected" : ""}>false</option></select>`;
		case OPTION.USER:
			return pick(e.users, "@");
		case OPTION.ROLE:
			return pick(e.roles, "@");
		case OPTION.CHANNEL:
			return pick(e.channels, "#");
		case OPTION.MENTIONABLE:
			return pick([...e.users, ...e.roles], "@");
		case OPTION.INTEGER:
		case OPTION.NUMBER:
			return `<input ${name} type="number" value="${escapeHtml(value)}">`;
		case OPTION.ATTACHMENT:
			return `<span class="hint">attachments aren't supported in the demo</span>`;
		default:
			return `<input ${name} type="text" value="${escapeHtml(value)}"${o.autocomplete ? ' data-autocomplete="1" autocomplete="off"' : ""}><div class="ac-list" data-for="${escapeHtml(o.name)}"></div>`;
	}
}

export function renderSlashForm(ui: PageState): void {
	const box = $("#slash-form");
	if (!ui.slash) {
		box.hidden = true;
		box.innerHTML = "";
		return;
	}
	const cmd = slashCommands(ui).find((c) => c.name === ui.slash!.name);
	if (!cmd) return;
	const s = sideAt(ui, composerSide(ui));
	let defs: OptionDef[];
	try {
		defs = optionsAt(cmd, ui.slash.path);
	} catch {
		ui.slash.path = [];
		defs = cmd.options ?? [];
	}
	const subs = defs.filter(
		(o) =>
			o.type === OPTION.SUB_COMMAND ||
			o.type === OPTION.SUB_COMMAND_GROUP,
	);
	const head = `<div class="slash-title">/${escapeHtml([cmd.name, ...ui.slash.path].join(" "))}<span>${escapeHtml(cmd.description ?? "")}</span></div>`;
	if (subs.length) {
		box.innerHTML = `${head}<div class="subs">${subs
			.map(
				(o) =>
					`<button class="suggestion" data-act="pick-sub" data-name="${escapeHtml(o.name)}"><b>${escapeHtml(o.name)}</b><span>${escapeHtml(o.description ?? "")}</span></button>`,
			)
			.join(
				"",
			)}</div><div class="buttons"><button data-act="slash-cancel">Cancel</button></div>`;
	} else {
		const field = (o: OptionDef) => {
			const req = o.required ? '<span class="req">*</span>' : "";
			const input = optionInput(
				ui,
				o,
				ui.slash!.values.get(o.name) ?? "",
				s,
			);
			return (
				`<label class="option-field"><span class="option-name">${escapeHtml(o.name)}${req}</span>` +
				`<span class="option-description">${escapeHtml(o.description ?? "")}</span>${input}</label>`
			);
		};
		box.innerHTML = `${head}<div class="options">${defs
			.map(field)
			.join(
				"",
			)}</div><div class="buttons"><button data-act="slash-cancel">Cancel</button><button class="btn-primary" data-act="slash-send">Send</button></div>`;
	}
	box.hidden = false;
	box.querySelector<HTMLElement>("input,select")?.focus();
}

export function autocomplete(ui: PageState, input: HTMLInputElement): void {
	clearTimeout(ui.autocompleteTimer);
	ui.autocompleteTimer = setTimeout(() => {
		if (!ui.slash) return;
		const id = ui.nextId++;
		const values = Object.fromEntries([
			...ui.slash.values,
			[input.dataset.option!, input.value],
		]);
		ui.pendingAutocomplete.set(id, (choices) => {
			const list = document.querySelector<HTMLElement>(
				`.ac-list[data-for="${CSS.escape(input.dataset.option!)}"]`,
			);
			if (!list) return;
			list.innerHTML = choices
				.map(
					(c) =>
						`<button class="suggestion" data-act="ac-pick" data-option="${escapeHtml(input.dataset.option!)}" data-value="${escapeHtml(String(c.value))}"><b>${escapeHtml(c.name)}</b></button>`,
				)
				.join("");
		});
		send({
			type: "autocomplete",
			id,
			side: composerSide(ui),
			as: ui.me,
			in: ui.channelKey,
			command: ui.slash.name,
			path: ui.slash.path,
			options: values,
			focused: input.dataset.option!,
		});
	}, 250);
}

export function readSlashValues(ui: PageState): void {
	if (!ui.slash) return;
	for (const el of document.querySelectorAll<
		HTMLInputElement | HTMLSelectElement
	>("#slash-form [data-option]"))
		ui.slash.values.set(el.dataset.option!, el.value);
}

export function sendComposer(ui: PageState): void {
	const input = $<HTMLInputElement>("#composer-input");
	const text = input.value;
	if (!text.trim() || !ui.state) return;
	if (text.startsWith("/")) {
		const name = text.slice(1).split(/\s/)[0]!;
		if (slashCommands(ui).some((c) => c.name === name)) {
			ui.slash = { name, path: [], values: new Map() };
			input.value = "";
			renderSuggestions(ui);
			renderSlashForm(ui);
			return;
		}
	}
	act(ui, { send: toTemplates(text, ui.state.sides) });
	input.value = "";
	renderSuggestions(ui);
}
