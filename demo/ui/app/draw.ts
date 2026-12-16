// Drawing into the page: only what changed, and keeping scroll boxes at the bottom.

import { $ } from "../dom.ts";
import type { PageState } from "./page-state.ts";

export function stickToBottom(ui: PageState, box: HTMLElement): void {
	if (!ui.scrolledUp.has(box.id)) box.scrollTop = box.scrollHeight;
}

export function draw(ui: PageState, sel: string, html: string): void {
	if (ui.drawn.get(sel) === html) return;
	ui.drawn.set(sel, html);
	$(sel).innerHTML = html;
}
