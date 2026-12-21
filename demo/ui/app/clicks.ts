// What clicking an element with a `data-act` does.

import { $ } from "../dom.ts";
import { findButton, typed, type ViewMessage } from "../../../sim/flow/view.ts";
import type { StepOf } from "../../../sim/flow/format.ts";
import { cleanUp, clearMarks } from "../playback.ts";
import { slashOptions } from "../chat-box.ts";
import { buttonLabels } from "../render.ts";
import { type PageState, logKinds } from "./page-state.ts";
import { send, act } from "./server.ts";
import {
	sideAt,
	message,
	refFor,
	toTemplates,
	optionPrefix,
	sideOf,
} from "./state.ts";
import { render, dock } from "./page-view.ts";
import { seekTo, jumpTo } from "./jump.ts";
import { nextMove, play } from "./player.ts";
import { hideModals } from "./modals.ts";
import {
	selectPopover,
	reactionPopover,
	react,
	messageMenu,
	jsonPopover,
} from "./popovers.ts";
import { share } from "./copy-json.ts";
import {
	renderSuggestions,
	renderSlashForm,
	readSlashValues,
} from "./slash-form.ts";

/** Closes every open overflow menu but `keep` (the one clicked in, if any). */
export function closeMenus(keep?: Element | null): void {
	for (const open of document.querySelectorAll(".overflow.open"))
		if (open !== keep) open.classList.remove("open");
}

function clickButton(ui: PageState, el: HTMLElement): void {
	// an overflow menu's item: the menu closes, as Discord's does
	el.closest(".overflow")?.classList.remove("open");
	const i = sideOf(el);
	const m = message(ui, i, el.dataset.msg!);
	if (!m) return;
	const index = Number(el.dataset.index);
	const labels = buttonLabels(m);
	const text = labels[index - 1];
	const unique =
		text !== undefined &&
		text !== "" &&
		labels.filter((l) => l === text).length === 1;
	const has = (v: ViewMessage) =>
		unique
			? findButton(v, text) !== undefined
			: buttonLabels(v).length >= index;
	act(ui, { click: unique ? text : index, ...refFor(ui, i, m.id, has) }, i);
}

/**
 * What each `data-act` does when clicked: `el` is the element that has it, `d` its
 * dataset, `ev` the click.
 */
export const CLICKS: Record<
	string,
	(click: {
		ui: PageState;
		el: HTMLElement;
		d: DOMStringMap;
		ev: MouseEvent;
	}) => void
> = {
	channel: ({ ui, d }) => {
		ui.channelKey = d.key!;
		ui.scrolledUp.clear();
		render(ui);
	},
	user: ({ ui, d }) => {
		ui.me = d.name!;
		ui.modalShown.clear();
		render(ui);
	},
	click: ({ ui, el }) => {
		clickButton(ui, el);
	},
	"toggle-menu": ({ el }) => {
		el.closest(".overflow")?.classList.toggle("open");
	},
	"open-select": ({ ui, el }) => {
		selectPopover(ui, el);
	},
	react: ({ ui, el, d }) => {
		react(ui, sideOf(el), d.msg!, d.emoji!);
	},
	"add-reaction": ({ ui, el }) => {
		reactionPopover(ui, el);
	},
	more: ({ ui, el }) => {
		const msg = el.closest<HTMLElement>(".msg");
		const r = el.getBoundingClientRect();
		if (msg) messageMenu(ui, msg, r.left, r.bottom + 4);
	},
	"msg-json": ({ ui, el }) => {
		jsonPopover(ui, el);
	},
	hide: ({ ui, d, ev }) => {
		ev.preventDefault();
		ui.hidden.add(d.msg!);
		ui.drawn.clear();
		render(ui);
	},
	spoiler: ({ ui, el }) => {
		el.classList.add("revealed");
	},
	"modal-json": ({ ui, el, d }) => {
		const s = sideAt(ui, sideOf(el));
		if (Object.hasOwn(s.modals, ui.me))
			// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
			share(ui, sideOf(el), s.modals[ui.me]!, d.op!);
	},
	"close-modal": ({ ui }) => {
		hideModals();
		send({ type: "dismiss", as: ui.me });
	},
	reset: ({ ui }) => {
		ui.playing = false;
		ui.anim?.abort("takeover");
		ui.captions.clear();
		ui.justDone = false;
		cleanUp();
		clearMarks();
		send({ type: "reset" });
	},
	next: ({ ui }) => {
		void nextMove(ui);
	},
	seek: ({ ui, d, ev }) => {
		if ((ev.target as HTMLElement).closest("#flow-steps"))
			seekTo(ui, Number(d.row));
	},
	resume: ({ ui }) => {
		jumpTo(ui, ui.state!.flow.ran);
	},
	play: ({ ui }) => {
		void play(ui);
	},
	pause: ({ ui }) => {
		ui.playing = false;
		render(ui);
	},
	dock: ({ ui, d }) => {
		dock(ui, Number(d.side));
		adoptDraft(ui, Number(d.side));
		$<HTMLInputElement>("#composer-input").focus();
	},
	latency: ({ ui }) => {
		send({
			type: "latency",
			restMs: Number($<HTMLInputElement>("#rest-ms").value),
			gatewayMs: Number($<HTMLInputElement>("#gateway-ms").value),
		});
	},
	"copy-flow": ({ ui, el }) => {
		navigator.clipboard.writeText(recordedFlow(ui)).then(
			() => (el.textContent = "Copied"),
			() => (el.textContent = "Copy failed"),
		);
	},
	"download-flow": ({ ui }) => {
		const a = document.createElement("a");
		a.href = URL.createObjectURL(
			new Blob([recordedFlow(ui)], { type: "application/json" }),
		);
		a.download = "recorded.json";
		a.click();
		// not right away: a browser may still be starting the download after click()
		const href = a.href;
		setTimeout(() => URL.revokeObjectURL(href), 10_000);
	},
	"log-side": ({ ui, d }) => {
		ui.logSide = Number(d.side);
		render(ui);
	},
	"log-kind": ({ ui, el }) => {
		const input = el as HTMLInputElement;
		if (input.checked) logKinds.add(input.value);
		else logKinds.delete(input.value);
		render(ui);
	},
	"pick-command": ({ ui, d }) => {
		ui.slash = { name: d.name!, path: [], values: new Map() };
		$<HTMLInputElement>("#composer-input").value = "";
		renderSuggestions(ui);
		renderSlashForm(ui);
	},
	"pick-sub": ({ ui, d }) => {
		ui.slash!.path.push(d.name!);
		renderSlashForm(ui);
	},
	"slash-cancel": ({ ui }) => {
		ui.slash = undefined;
		renderSlashForm(ui);
	},
	"slash-send": ({ ui }) => {
		readSlashValues(ui);
		const s = ui.slash!;
		const options = Object.fromEntries(
			[...s.values]
				.filter(([, v]) => v !== "")
				.map(([k, v]) => [k, toTemplates(v, ui.state!.sides)]),
		);
		ui.slash = undefined;
		renderSlashForm(ui);
		act(ui, {
			slash: [s.name, ...s.path].join(" "),
			...(Object.keys(options).length ? { options } : {}),
		});
	},
	"ac-pick": ({ ui, el, d }) => {
		const input = document.querySelector<HTMLInputElement>(
			`#slash-form input[data-option="${CSS.escape(d.option!)}"]`,
		);
		if (input) input.value = d.value!;
		el.parentElement!.innerHTML = "";
	},
};

/** A draft in the side's chat box (a draft step typed it) goes into the composer to edit. */
function adoptDraft(ui: PageState, i: number): void {
	const box = document.getElementById(`pane-fake-${i}`);
	const s = sideAt(ui, i);
	if (!box?.dataset.draft || !Object.hasOwn(s.drafts, ui.me)) return;
	// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
	const step = s.drafts[ui.me]!.chat as
		StepOf<"send"> | StepOf<"slash"> | undefined;
	if (!step) return;
	ui.adopted = box.dataset.draft;
	if ("send" in step)
		$<HTMLInputElement>("#composer-input").value = typed(
			String(step.send),
			s.names,
		);
	else {
		const [name = "", ...path] = String(step.slash).split(/\s+/);
		ui.slash = {
			name,
			path,
			values: new Map(
				slashOptions(
					step as {
						slash: string;
						options?: Record<string, unknown>;
					},
					s.names,
					(command, option) => optionPrefix(ui, command, option, i),
				).map(([k, v]) => [k, v.replace(/^[#@]/, "")]),
			),
		};
		renderSlashForm(ui);
	}
	render(ui);
}

function recordedFlow(ui: PageState): string {
	return JSON.stringify(
		{
			name: "Recorded",
			description: `Recorded in the demo on ${new Date().toISOString().slice(0, 10)}.`,
			world: ui.state!.world,
			steps: ui.state!.recorded,
		},
		null,
		"\t",
	);
}
