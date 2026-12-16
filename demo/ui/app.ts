// The demo UI: a Discord-like client for the fake Discord(s) the demo server runs. It
// shows the server's state and turns what the user does into flow steps (format.ts) that the
// server runs as the gateway events and interactions Discord would send. With two sides
// (before/after) both are shown next to each other and actions go to both.
//
// This module wires the page's events to the modules in app/.

import type { ServerMessage } from "../socket-messages.ts";
import { type PageState, createPageState } from "./app/page-state.ts";
import { ws, send } from "./app/server.ts";
import { render } from "./app/page-view.ts";
import { nextMove, takeOver } from "./app/player.ts";
import { submitModal } from "./app/modals.ts";
import { closePopover, messageMenu } from "./app/popovers.ts";
import {
	renderSuggestions,
	renderSlashForm,
	autocomplete,
	sendComposer,
} from "./app/slash-form.ts";
import { CLICKS } from "./app/clicks.ts";
import { STRING_CLICKS, startStrings, stringsArrived } from "./app/strings.ts";

/** Runs the page on `ui`, its state. */
function startPage(ui: PageState): void {
	// first: a click on a marked string opens its editor before the page's handlers see it
	startStrings(ui);
	ws.addEventListener("message", (e) => {
		const m = JSON.parse(e.data as string) as ServerMessage;
		if (m.type === "state") {
			ui.state = m.state;
			if (!ui.state.users.includes(ui.me))
				ui.me = ui.state.users.includes("member")
					? "member"
					: ui.state.users[0]!;
			render(ui);
			for (let i = ui.waiters.length - 1; i >= 0; i--)
				if (ui.waiters[i]!()) ui.waiters.splice(i, 1);
		} else if (m.type === "strings") {
			stringsArrived(ui, m.strings);
		} else if (m.type === "autocomplete") {
			ui.pendingAutocomplete.get(m.id)?.(m.choices);
			ui.pendingAutocomplete.delete(m.id);
		}
	});

	// ---------------------------------------------------------------- drawing

	/** Scroll boxes the user hasn't scrolled up in stay at the bottom as content arrives. */
	document.addEventListener(
		"scroll",
		(ev) => {
			const box = ev.target as HTMLElement;
			if (!box.id) return;
			if (box.scrollHeight - box.scrollTop - box.clientHeight < 40)
				ui.scrolledUp.delete(box.id);
			else ui.scrolledUp.add(box.id);
		},
		true,
	);

	document.addEventListener("click", (ev) => {
		const t = ev.target as HTMLElement;
		if (!t.closest("#popover") && !t.closest("[data-act=open-select]"))
			closePopover();
		const el = t.closest<HTMLElement>("[data-act]");
		if (!el || !ui.state) return;
		if (Object.hasOwn(STRING_CLICKS, el.dataset.act!)) {
			// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
			STRING_CLICKS[el.dataset.act!]!(ui, el);
			return;
		}
		const handler = Object.hasOwn(CLICKS, el.dataset.act!)
			? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn)
				CLICKS[el.dataset.act!]
			: undefined;
		handler?.({ ui, el, d: el.dataset, ev });
	});

	document.addEventListener("change", (ev) => {
		const t = ev.target as HTMLElement;
		if (t.id === "flow-select")
			send({ type: "flow", file: (t as HTMLSelectElement).value });
		if (t.id === "mirror") ui.mirror = (t as HTMLInputElement).checked;
	});

	document.addEventListener("input", (ev) => {
		const t = ev.target as HTMLInputElement;
		if (t.id === "composer-input") renderSuggestions(ui);
		if (t.dataset.autocomplete) autocomplete(ui, t);
	});

	document.addEventListener("submit", (ev) => {
		const form = ev.target as HTMLFormElement;
		ev.preventDefault();
		if (form.dataset.act === "submit-modal") submitModal(ui, form);
		if (form.id === "composer") sendComposer(ui);
	});

	// acting on the page during an animation or Play takes over from the flow
	document.addEventListener(
		"pointerdown",
		(ev) => {
			const t = ev.target as HTMLElement;
			if (ev.isTrusted && t.closest("#main, #sidebar, #popover"))
				takeOver(ui);
		},
		true,
	);

	// right-click on a message: its context menu
	document.addEventListener("contextmenu", (ev) => {
		const msg = (ev.target as HTMLElement).closest<HTMLElement>(".msg");
		if (!msg || !ui.state) return;
		ev.preventDefault();
		messageMenu(ui, msg, ev.clientX, ev.clientY);
	});

	document.addEventListener("keydown", (ev) => {
		const t = ev.target as HTMLElement;
		const typing = t.closest("input, textarea, select, [contenteditable]");
		// → or Space: Next step, as a video player's controls
		if (
			!typing &&
			!ev.ctrlKey &&
			!ev.metaKey &&
			!ev.altKey &&
			(ev.key === "ArrowRight" || ev.key === " ")
		) {
			ev.preventDefault();
			void nextMove(ui);
			return;
		}
		if (ev.key === "Escape") {
			closePopover();
			if (ui.slash) {
				ui.slash = undefined;
				renderSlashForm(ui);
			}
		}
	});
}

startPage(createPageState());
