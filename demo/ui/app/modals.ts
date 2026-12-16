// The modals each pane shows over its messages: drawing them, filling in a draft step's
// answers, and submitting them as a flow step.

import { COMPONENT, typed } from "../../../sim/flow/view.ts";
import { setField } from "../playback.ts";
import { renderModal } from "../render.ts";
import type { PageState } from "./page-state.ts";
import { act } from "./server.ts";
import { ctxFor, entities, sideOf } from "./state.ts";

/** Each pane shows its own side's modal over its messages, so both sides' modals can be
 * compared and the flow controls stay usable. */
export function renderModalIfAny(ui: PageState): void {
	ui.state!.sides.forEach((s, i) => {
		const overlay = document.getElementById(`pane-modal-${i}`);
		if (!overlay) return;
		if (!Object.hasOwn(s.modals, ui.me)) {
			overlay.hidden = true;
			overlay.innerHTML = "";
			ui.modalShown.delete(i);
			return;
		}
		// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
		const modal = s.modals[ui.me]!;
		const key = `${ui.me}:${modal.custom_id}`;
		if (ui.modalShown.get(i) === key) return;
		ui.modalShown.set(i, key);
		overlay.innerHTML = renderModal(modal, entities(s), ctxFor(ui, s));
		overlay
			.querySelector(".modal-close")
			?.insertAdjacentHTML(
				"beforebegin",
				'<span class="modal-tools"><button type="button" data-act="modal-json" data-op="copy">Copy JSON</button><button type="button" data-act="modal-json" data-op="edit">Open in editor</button></span>',
			);
		overlay.hidden = false;
		ui.formDraftShown.delete(i);
		if (!ui.anim)
			overlay
				.querySelector<HTMLElement>("input,textarea,select")
				?.focus();
	});
	applyFormDrafts(ui);
}

/** What a draft step filled in a form, put in the form on the page. */
function applyFormDrafts(ui: PageState): void {
	ui.state!.sides.forEach((s, i) => {
		const form = document.querySelector<HTMLElement>(
			`#pane-modal-${i} form.modal`,
		);
		const d = Object.hasOwn(s.drafts, ui.me)
			? // eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
				s.drafts[ui.me]!.form
			: undefined;
		if (!form || !d) return;
		const json = JSON.stringify([ui.modalShown.get(i), d]);
		if (ui.formDraftShown.get(i) === json) return;
		ui.formDraftShown.set(i, json);
		for (const [k, v] of Object.entries(d))
			setField(form, k, typeof v === "string" ? typed(v, s.names) : v);
	});
}

export function hideModals(): void {
	for (const el of document.querySelectorAll<HTMLElement>(".pane-modal"))
		el.hidden = true;
}

export function submitModal(ui: PageState, form: HTMLFormElement): void {
	// field labels come from the bot's modal: a null-prototype object
	const answers = Object.create(null) as Record<
		string,
		string | boolean | string[]
	>;
	for (const el of form.querySelectorAll<
		HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
	>("[name]")) {
		const key = el.name;
		const type = Number(el.dataset.type);
		if (el instanceof HTMLSelectElement) {
			const v = [...el.selectedOptions]
				.map((o) => o.value)
				.filter((x) => x);
			if (v.length) answers[key] = el.multiple ? v : v[0]!;
			// emptied: say so, or the select would keep its defaults
			else if ([...el.options].some((o) => o.defaultSelected))
				answers[key] = [];
		} else if (el instanceof HTMLInputElement && el.type === "checkbox") {
			if (type === COMPONENT.CHECKBOX) answers[key] = el.checked;
			else if (el.checked)
				answers[key] = [
					...((answers[key] as string[]) ?? []),
					el.value,
				];
			else answers[key] ??= [];
		} else if (el instanceof HTMLInputElement && el.type === "radio") {
			if (el.checked) answers[key] = el.value;
		} else if (type === COMPONENT.FILE_UPLOAD) {
			const files = el.value
				.split(",")
				.map((f) => f.trim())
				.filter((f) => f);
			if (files.length) answers[key] = files;
		} else answers[key] = el.value;
	}
	hideModals();
	act(ui, { submit: answers }, sideOf(form));
}
