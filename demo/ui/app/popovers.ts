// Popovers: a select menu's choices, the reaction picker, a message's context menu, and a
// message's Copy JSON and Open in editor.

import { $ } from "../dom.ts";
import {
	allComponents,
	type Component,
	COMPONENT,
} from "../../../sim/flow/view.ts";
import { COMMAND } from "../../../sim/flow/slash.ts";
import { escapeHtml } from "../markdown.ts";
import { APPS_ICON, QUICK_REACTIONS } from "../render.ts";
import type { PageState } from "./page-state.ts";
import { act } from "./server.ts";
import { sideAt, visible, message, refFor, entities, sideOf } from "./state.ts";
import { messagePayload, share } from "./copy-json.ts";

export function closePopover(): void {
	$("#popover").hidden = true;
	$("#popover").innerHTML = "";
	$("#popover").classList.remove("bare");
}

function openPopover(anchor: HTMLElement, html: string): HTMLElement {
	const p = $("#popover");
	p.classList.remove("bare");
	p.innerHTML = html;
	p.hidden = false;
	const r = anchor.getBoundingClientRect();
	const top = Math.min(r.bottom + 4, window.innerHeight - p.offsetHeight - 8);
	p.style.top = `${Math.max(8, top)}px`;
	p.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - p.offsetWidth - 8))}px`;
	return p;
}

const COMMON_EMOJI = [
	...QUICK_REACTIONS,
	"🎉",
	"✅",
	"❌",
	"📬",
	"🗑️",
	"🏅",
	"⭐",
];

/** The choices a select menu offers: its own options, or this side's users, roles or channels. */
function selectChoices(
	sel: Component,
	e: ReturnType<typeof entities>,
): { label: string; description?: string }[] {
	const labels = (names: string[]) => names.map((label) => ({ label }));
	switch (sel.type) {
		case COMPONENT.STRING_SELECT:
			return (sel.options ?? []).map((o) => ({
				label: o.label,
				...(o.description ? { description: o.description } : {}),
			}));
		case COMPONENT.USER_SELECT:
			return labels(e.users);
		case COMPONENT.ROLE_SELECT:
			return labels(e.roles);
		case COMPONENT.CHANNEL_SELECT:
			return labels(e.channels);
		default:
			// a mentionable select
			return labels([...e.users, ...e.roles]);
	}
}

export function selectPopover(
	ui: PageState,
	el: HTMLElement,
): HTMLElement | null {
	const i = sideOf(el);
	const m = message(ui, i, el.dataset.msg!);
	const sel = m
		? allComponents(m.components).find(
				(c) => c.custom_id === el.dataset.customId,
			)
		: undefined;
	if (!m || !sel) return null;
	const s = sideAt(ui, i);
	const e = entities(s);
	// what the select has chosen now shows ticked
	const chosen = new Set([
		...(sel.options ?? []).filter((o) => o.default).map((o) => o.label),
		...(sel.default_values ?? []).map((v) => e.names[v.id] ?? v.id),
	]);
	const choices = selectChoices(sel, e);
	const many = (sel.max_values ?? 1) > 1;
	const title = `<div class="popover-title">${escapeHtml(sel.placeholder ?? "Choose")}${many ? ` <small>(${sel.min_values ?? 1}–${sel.max_values})</small>` : ""}</div>`;
	const option = (c: { label: string; description?: string }) => {
		const label = escapeHtml(c.label);
		const box = many
			? `<input type="checkbox" value="${label}"${chosen.has(c.label) ? " checked" : ""}>`
			: "";
		const small = c.description
			? `<small>${escapeHtml(c.description)}</small>`
			: "";
		// a user's, role's or channel's name is the world's, not the bot's: no string review mark
		return `<label class="option${sel.type === COMPONENT.STRING_SELECT ? "" : " str-skip"}">${box}<span data-act="${many ? "" : "choose"}" data-value="${label}">${label}${small}</span></label>`;
	};
	const choose = many
		? '<button class="btn btn-primary" data-act="choose-many">Choose</button>'
		: "";
	const p = openPopover(
		el,
		`${title}${choices.map(option).join("")}${choose}`,
	);
	const done = (values: string[]) => {
		closePopover();
		act(
			ui,
			{
				select: values,
				...(sel.placeholder ? { placeholder: sel.placeholder } : {}),
				...refFor(ui, i, m.id, (v) =>
					allComponents(v.components).some(
						(c) =>
							c.type === sel.type &&
							(sel.placeholder === undefined ||
								c.placeholder === sel.placeholder),
					),
				),
			},
			i,
		);
	};
	p.onclick = (ev) => {
		const t = ev.target as HTMLElement;
		if (t.closest("[data-act=choose]"))
			done([t.closest<HTMLElement>("[data-act=choose]")!.dataset.value!]);
		if (t.closest("[data-act=choose-many]"))
			done(
				[...p.querySelectorAll<HTMLInputElement>("input:checked")].map(
					(x) => x.value,
				),
			);
	};
	return p;
}

export function reactionPopover(
	ui: PageState,
	el: HTMLElement,
	id = el.dataset.msg!,
): HTMLElement {
	const i = sideOf(el);
	const custom = sideAt(ui, i).emojis.map((e) => `:${e.name}:`);
	const p = openPopover(
		el,
		`<div class="popover-title">Add a reaction</div><div class="emoji-grid">${[
			...COMMON_EMOJI,
			...custom,
		]
			.map(
				(e) =>
					`<button data-emoji="${escapeHtml(e)}">${escapeHtml(e)}</button>`,
			)
			.join("")}</div>`,
	);
	p.onclick = (ev) => {
		const b = (ev.target as HTMLElement).closest<HTMLElement>(
			"[data-emoji]",
		);
		if (!b) return;
		closePopover();
		react(ui, i, id, b.dataset.emoji!);
	};
	return p;
}

export function react(
	ui: PageState,
	i: number,
	id: string,
	emoji: string,
): void {
	const k = visible(ui, i)
		.reverse()
		.findIndex((m) => m.id === id);
	act(ui, { react: emoji, on: { last: k + 1 } }, i);
}

/**
 * A message's context menu (right-click, or More in its hover bar): Add Reaction, Apps with
 * the bot's message commands, and the message's JSON. Ephemeral messages have neither
 * reactions nor Apps, as on Discord.
 */
export function messageMenu(
	ui: PageState,
	el: HTMLElement,
	x: number,
	y: number,
): HTMLElement | null {
	const i = sideOf(el);
	const id = el.dataset.id ?? el.dataset.msg!;
	const msg = message(ui, i, id);
	if (!msg) return null;
	const cmds = sideAt(ui, i).commands.filter(
		(c) => c.type === COMMAND.MESSAGE,
	);
	const p = $("#popover");
	p.classList.add("bare");
	p.innerHTML = `<div class="context-menu">${
		msg.ephemeralFor
			? ""
			: `<div class="menu-item" data-menu="react">Add Reaction<span class="chev">›</span></div><div class="menu-item sub" data-sub="apps">Apps<span class="chev">›</span><div class="context-menu submenu">${
					cmds.length
						? cmds
								.map(
									(c) =>
										`<div class="menu-item" data-cmd="${escapeHtml(c.name)}">${APPS_GLYPH}${escapeHtml(c.name)}</div>`,
								)
								.join("")
						: '<div class="menu-item disabled">No apps</div>'
				}</div></div><div class="menu-sep"></div>`
	}<div class="menu-item" data-json="copy">Copy JSON</div><div class="menu-item" data-json="edit">Open in editor</div></div>`;
	p.hidden = false;
	p.style.left = `${Math.max(8, Math.min(x, innerWidth - p.offsetWidth - 8))}px`;
	p.style.top = `${Math.max(8, Math.min(y, innerHeight - p.offsetHeight - 8))}px`;
	p.onclick = (ev) => {
		const t = ev.target as HTMLElement;
		const j = t.closest<HTMLElement>("[data-json]");
		if (j) {
			closePopover();
			share(ui, i, messagePayload(msg), j.dataset.json!);
			return;
		}
		if (t.closest("[data-menu=react]")) {
			closePopover();
			reactionPopover(ui, el, id);
			return;
		}
		const b = t.closest<HTMLElement>("[data-cmd]");
		if (!b) return;
		closePopover();
		const k = visible(ui, i)
			.reverse()
			.findIndex((m) => m.id === id);
		act(ui, { menu: b.dataset.cmd!, on: { last: k + 1 } }, i);
	};
	return p.querySelector<HTMLElement>(".context-menu");
}

const APPS_GLYPH = `<span class="apps-glyph">${APPS_ICON}</span>`;

/** A message's Copy JSON and Open in editor. */
export function jsonPopover(ui: PageState, el: HTMLElement): void {
	const i = sideOf(el);
	const m = message(ui, i, el.dataset.msg!);
	if (!m) return;
	const p = openPopover(
		el,
		'<button class="option" data-json="copy">Copy JSON</button><button class="option" data-json="edit">Open in editor</button>',
	);
	p.onclick = (ev) => {
		const b = (ev.target as HTMLElement).closest<HTMLElement>(
			"[data-json]",
		);
		if (!b) return;
		closePopover();
		share(ui, i, messagePayload(m), b.dataset.json!);
	};
}
