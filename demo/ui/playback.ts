// Playing a flow step as a user would do it: a mouse cursor moves to what the step acts
// on and clicks it, text is typed into the side's chat box or the open form. Only looks:
// the server runs the step itself once the animation is over (or skipped). Every wait
// ends at once when the animation is aborted (Next step during an animation finishes it).

import type { Step } from "../flow/flow.ts";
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
};

const MOVE_MS = 450;
const CLICK_MS = 160;
/** a long text is typed faster, so typing never takes much longer than this */
const TYPE_MS = 1400;
const CHAR_MS = 32;

function wait(ms: number, signal: AbortSignal): Promise<void> {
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
			'<svg width="22" height="22" viewBox="0 0 24 24"><path d="M5 2l14 11.5-6.6.6 3.9 7.4-2.8 1.5-3.9-7.5L5 20z" fill="#fff" stroke="#000" stroke-width="1.4" stroke-linejoin="round"/></svg>';
		c.style.transform = `translate(${innerWidth / 2}px, ${innerHeight / 2}px)`;
		document.body.append(c);
	}
	c.hidden = false;
	return c;
}

/** Moves the cursor onto `el` (scrolled into view first). */
async function moveTo(el: Element, signal: AbortSignal): Promise<void> {
	el.scrollIntoView({ block: "nearest" });
	const r = el.getBoundingClientRect();
	const c = cursor();
	c.style.transition = signal.aborted
		? "none"
		: `transform ${MOVE_MS}ms ease`;
	c.style.transform = `translate(${r.left + Math.min(r.width / 2, 40)}px, ${r.top + r.height / 2}px)`;
	await wait(MOVE_MS + 30, signal);
}

async function click(el: Element, signal: AbortSignal): Promise<void> {
	await moveTo(el, signal);
	const c = cursor();
	c.classList.add("down");
	el.classList.add("pressed");
	await wait(CLICK_MS, signal);
	c.classList.remove("down");
	el.classList.remove("pressed");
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

/** A flow text's templates as the user would type them: `{#welcome}` is #welcome. */
function typed(text: string): string {
	return text
		.replace(/\{#([^{}]+?)\}/g, "#$1")
		.replace(/\{@([^{}]+?)\}/g, "@$1")
		.replace(/\{:(\w+):\}/g, ":$1:");
}

/** The side's chat box, as the animation shows it. */
function chatBox(side: number): HTMLElement | null {
	return document.getElementById(`pane-fake-${side}`);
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
			!messageTranscript(m, stage.names).includes(typed(ref.contains))
		)
			return false;
		return true;
	});
	return ref?.last !== undefined
		? list[ref.last - 1]
		: list.find((m) => has(m));
}

function messageEl(stage: Stage, m: ViewMessage): Element | null {
	return document.querySelector(
		`#pane-${stage.side} .msg[data-id="${CSS.escape(m.id)}"]`,
	);
}

/** Plays `step` on the stage's side. Resolves when done, or at once once aborted. */
export async function animate(step: Step, stage: Stage): Promise<void> {
	const s = step as Record<string, any>;
	const { signal } = stage;
	const pane = `#pane-${stage.side}`;
	if ("send" in s || "slash" in s) {
		const box = chatBox(stage.side);
		if (!box) return;
		await click(box, signal);
		box.classList.add("typing");
		if ("send" in s) {
			await type(
				typed(s.send as string),
				(t) => (box.textContent = t),
				signal,
			);
		} else {
			const head = `/${s.slash as string}`;
			await type(
				head,
				(t) =>
					(box.innerHTML = `<span class="slash-cmd">${escapeHtml(t)}</span>`),
				signal,
			);
			let done = `<span class="slash-cmd">${escapeHtml(head)}</span>`;
			for (const [name, value] of Object.entries(
				(s.options ?? {}) as Record<string, unknown>,
			)) {
				const raw = typed(String(value));
				const prefix =
					stage.optionPrefix?.(s.slash as string, name) ?? "";
				const v = raw.startsWith(prefix) ? raw : prefix + raw;
				await type(
					v,
					(t) =>
						(box.innerHTML = `${done}<span class="slash-opt"><b>${escapeHtml(name)}</b>${escapeHtml(t)}</span>`),
					signal,
				);
				done += `<span class="slash-opt"><b>${escapeHtml(name)}</b>${escapeHtml(v)}</span>`;
			}
		}
		await wait(250, signal);
		return;
	}
	if ("click" in s) {
		const label = s.click as string | number;
		const m = pick(stage, s.on, (v) =>
			typeof label === "number"
				? allComponents(v.components).filter(
						(c) => c.type === COMPONENT.BUTTON,
					).length >= label
				: !!findButton(v, label),
		);
		if (!m) return;
		const buttons = allComponents(m.components).filter(
			(c) => c.type === COMPONENT.BUTTON,
		);
		const index =
			typeof label === "number"
				? label
				: buttons.indexOf(findButton(m, label)!) + 1;
		const el = document.querySelector(
			`${pane} button[data-act="click"][data-msg="${CSS.escape(m.id)}"][data-index="${index}"]`,
		);
		if (el) await click(el, signal);
		return;
	}
	if ("select" in s) {
		const m = pick(stage, s.on, (v) => !!findSelect(v, s.placeholder));
		const el =
			m &&
			messageEl(stage, m)?.querySelector(
				'button[data-act="open-select"]',
			);
		if (el) {
			await click(el, signal);
			const label = el.querySelector("span");
			if (label)
				label.textContent = (s.select as string[])
					.map(typed)
					.join(", ");
			await wait(300, signal);
		}
		return;
	}
	if ("submit" in s) {
		const form = document.querySelector<HTMLFormElement>(
			`#pane-modal-${stage.side} form.modal`,
		);
		if (!form) return;
		for (const [key, value] of Object.entries(
			s.submit as Record<string, unknown>,
		)) {
			const field = [
				...form.querySelectorAll<
					HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
				>("[name]"),
			].find((f) => f.name === key);
			if (!field) continue;
			await click(field, signal);
			if (field instanceof HTMLSelectElement) {
				const wanted = [value].flat().map(String);
				for (const o of field.options)
					o.selected = wanted.includes(o.value);
				await wait(250, signal);
			} else if (
				field instanceof HTMLInputElement &&
				field.type === "checkbox"
			)
				field.checked = value === true;
			else
				await type(
					typed(String(value)),
					(t) => (field.value = t),
					signal,
				);
		}
		const submit = form.querySelector('button[type="submit"]');
		if (submit) await click(submit, signal);
		return;
	}
	if ("react" in s || "menu" in s) {
		const m = pick(stage, s.on, (v) => !v.ephemeralFor);
		const el = m && messageEl(stage, m);
		if (el) await moveTo(el, signal);
		await wait(200, signal);
	}
}

/** The chat boxes back to empty. */
export function clearChatBoxes(): void {
	for (const box of document.querySelectorAll<HTMLElement>(".fake-input")) {
		box.classList.remove("typing");
		box.textContent = "";
	}
}
