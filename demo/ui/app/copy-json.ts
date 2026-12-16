// A message or modal's JSON: copied, or opened in the editor (demo/ui/editor/page.ts).

import { FLAG, type ViewMessage } from "../../../sim/flow/view.ts";
import { editorLink, namesIn } from "../share.ts";
import type { PageState } from "./page-state.ts";
import { sideAt } from "./state.ts";

/** A message as the JSON a bot sends (what the editor, demo/ui/editor/page.ts, takes). */
export function messagePayload(m: ViewMessage): object {
	return {
		...(m.content ? { content: m.content } : {}),
		...(m.embeds.length ? { embeds: m.embeds } : {}),
		...(m.components.length ? { components: m.components } : {}),
		flags:
			m.flags & (FLAG.V2 | FLAG.EPHEMERAL | FLAG.SUPPRESS_NOTIFICATIONS),
	};
}

/** Copies a message or modal's JSON ("copy"), or opens it in the editor ("edit"). */
export function share(
	ui: PageState,
	i: number,
	doc: object,
	how: string,
): void {
	const json = JSON.stringify(doc, null, 2);
	if (how === "edit") {
		window.open(
			editorLink({ doc, names: namesIn(json, sideAt(ui, i).names) }),
			"_blank",
		);
		return;
	}
	navigator.clipboard.writeText(json).then(
		() => toast("Copied the JSON."),
		() => toast("Couldn't copy: the browser refused."),
	);
}

function toast(text: string): void {
	const el = document.createElement("div");
	el.className = "toast";
	el.textContent = text;
	document.body.append(el);
	setTimeout(() => el.remove(), 2000);
}
