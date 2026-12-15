// The editor's checks of a message or modal: what Discord would refuse, or show
// differently (page.ts shows them under the canvas).

import { allComponents, COMPONENT as C } from "../../flow/view.ts";
import { isModal, isV2, type Doc } from "./model.ts";

/** What Discord would refuse, or show differently. */
export function issues(doc: Doc): string[] {
	const out: string[] = [];
	const all = allComponents(doc.components ?? []);
	if (isModal(doc)) {
		if (!doc.title) out.push("A modal needs a title.");
		if (doc.title.length > 45) out.push("The title is over 45 characters.");
		if (doc.components.length > 5) out.push("A modal has at most 5 parts.");
		if (!doc.custom_id) out.push("The modal has no custom ID.");
	} else {
		const v2 = isV2(doc);
		if (v2 && (doc.content || doc.embeds?.length))
			out.push("A components v2 message can't have content or embeds.");
		if (!v2 && (doc.components ?? []).some((c) => c.type !== C.ROW))
			out.push(
				"Without components v2, a message has only rows of buttons and selects.",
			);
		if (all.length > 40) out.push(`${all.length} components: at most 40.`);
		const chars = all.reduce(
			(n, c) =>
				n + (c.type === C.TEXT_DISPLAY ? (c.content ?? "").length : 0),
			0,
		);
		if (chars > 4000)
			out.push(`${chars} characters of text: at most 4000.`);
		if (
			!v2 &&
			!doc.content &&
			!doc.embeds?.length &&
			!(doc.components ?? []).length
		)
			out.push("The message is empty.");
	}
	for (const c of all) {
		if (c.type === C.ROW) {
			const list = c.components ?? [];
			if (!list.length) out.push("A row is empty.");
			if (list.length > 5) out.push("A row has more than 5 buttons.");
			if (list.some((x) => x.type !== C.BUTTON) && list.length > 1)
				out.push("A select has to be alone in its row.");
		}
		if (c.type === C.CONTAINER && !(c.components ?? []).length)
			out.push("A container is empty: drag something into it.");
		if (c.type === C.SECTION) {
			const n = (c.components ?? []).length;
			if (n < 1 || n > 3) out.push("A section has 1 to 3 texts.");
			if (!c.accessory)
				out.push("A section needs a button or thumbnail beside it.");
		}
		if (c.type === C.BUTTON && !c.url && !c.custom_id)
			out.push(`The button "${c.label ?? ""}" has no custom ID.`);
		if (c.type === C.BUTTON && !c.label && !c.emoji)
			out.push("A button has no label or emoji.");
		if (c.type === C.STRING_SELECT && !(c.options ?? []).length)
			out.push("A select has no options.");
	}
	const ids = all.map((c) => c.custom_id).filter((x) => x);
	const twice = ids.filter((x, i) => ids.indexOf(x) !== i);
	if (twice.length)
		out.push(`Custom IDs used twice: ${[...new Set(twice)].join(", ")}.`);
	return out;
}
