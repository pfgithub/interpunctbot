// A short, readable text form of a message or modal: one line per part, indented by what it's
// in. For pasting into a chat with someone (or a model) who wants the layout, not the raw JSON:
// it's a fraction of the JSON's length, and only goes one way (it isn't read back).

import {
	BUTTON_STYLE,
	COMPONENT as C,
	MENU_ITEM_STYLE,
	SELECT_KIND,
	FLAG,
	type Component,
} from "../../../sim/flow/view.ts";
import { isModal, type Doc } from "./model.ts";

const q = (s: string) => JSON.stringify(s);

function emoji(e: Component["emoji"]): string {
	if (!e) return "";
	return ` ${e.id ? `<:${e.name ?? ""}:${e.id}>` : (e.name ?? "")}`;
}

function attrs(c: Component): string {
	const out: string[] = [];
	if (c.custom_id) out.push(`#${c.custom_id}`);
	if (c.url) out.push(c.url);
	if (c.disabled) out.push("disabled");
	return out.length ? ` ${out.join(" ")}` : "";
}

/** Where a part's lines go: the output, its depth, and its own line's start. */
type At = { depth: number; out: string[]; pad: string };

/** The parts inside a part, one level deeper. */
function kids(list: Component[] | undefined, at: At): void {
	for (const k of list ?? []) lines(k, at.depth + 1, at.out);
}

function selectLines(c: Component, kind: string, at: At): void {
	const range =
		c.min_values !== undefined || c.max_values !== undefined
			? ` pick=${c.min_values ?? 1}..${c.max_values ?? 1}`
			: "";
	at.out.push(
		`${at.pad}${kind}${c.placeholder ? ` ${q(c.placeholder)}` : ""}${attrs(c)}${range}`,
	);
	for (const o of c.options ?? [])
		at.out.push(
			`${"  ".repeat(at.depth + 1)}option${emoji(o.emoji)} ${q(o.label)}${o.value !== o.label ? ` =${q(o.value)}` : ""}${o.description ? ` (${q(o.description)})` : ""}${o.default ? " default" : ""}`,
		);
}

/** The lines of each kind of part, by its type. */
const KINDS: Record<number, (c: Component, at: At) => void> = {
	[C.ROW]: (c, at) => {
		at.out.push(`${at.pad}row`);
		kids(c.components, at);
	},
	[C.BUTTON]: (c, at) => {
		at.out.push(
			`${at.pad}button ${BUTTON_STYLE[c.style ?? 2] ?? c.style}${emoji(c.emoji)}${c.label ? ` ${q(c.label)}` : ""}${attrs(c)}`,
		);
	},
	[C.TEXT_DISPLAY]: (c, at) => {
		at.out.push(`${at.pad}text ${q(c.content ?? "")}`);
	},
	[C.SECTION]: (c, at) => {
		at.out.push(`${at.pad}section`);
		kids(c.components, at);
		if (c.accessory) lines(c.accessory, at.depth + 1, at.out, "beside: ");
	},
	[C.THUMBNAIL]: (c, at) => {
		at.out.push(
			`${at.pad}thumbnail ${c.media?.url ?? ""}${c.description ? ` ${q(c.description)}` : ""}${c.spoiler ? " spoiler" : ""}`,
		);
	},
	[C.MEDIA_GALLERY]: (c, at) => {
		at.out.push(`${at.pad}gallery`);
		for (const i of c.items ?? [])
			at.out.push(
				`${"  ".repeat(at.depth + 1)}image ${i.media?.url ?? ""}${i.description ? ` ${q(i.description)}` : ""}${i.spoiler ? " spoiler" : ""}`,
			);
	},
	[C.FILE]: (c, at) => {
		at.out.push(
			`${at.pad}file ${c.file?.url ?? ""}${c.spoiler ? " spoiler" : ""}`,
		);
	},
	[C.SEPARATOR]: (c, at) => {
		at.out.push(
			`${at.pad}separator${c.spacing === 2 ? " large" : ""}${c.divider === false ? " invisible" : ""}`,
		);
	},
	[C.CONTAINER]: (c, at) => {
		at.out.push(
			`${at.pad}container${c.accent_color != null ? ` #${c.accent_color.toString(16).padStart(6, "0")}` : ""}${c.spoiler ? " spoiler" : ""}`,
		);
		kids(c.components, at);
	},
	[C.TEXT_INPUT]: (c, at) => {
		at.out.push(
			`${at.pad}input ${c.style === 2 ? "paragraph" : "short"}${c.label ? ` ${q(c.label)}` : ""}${attrs(c)}${c.placeholder ? ` placeholder=${q(c.placeholder)}` : ""}${c.required === false ? " optional" : ""}`,
		);
	},
	[C.COLLAPSIBLE]: (c, at) => {
		at.out.push(`${at.pad}collapsible`);
		for (const i of c.items ?? []) {
			at.out.push(
				`${"  ".repeat(at.depth + 1)}part ${q(i.label ?? "")}${i.description ? ` (${q(i.description)})` : ""}${i.expanded ? " open" : ""}`,
			);
			for (const k of i.components ?? []) lines(k, at.depth + 2, at.out);
		}
	},
	[C.OVERFLOW_MENU]: (c, at) => {
		at.out.push(`${at.pad}menu`);
		for (const g of c.groups ?? []) {
			const pad = "  ".repeat(at.depth + 1);
			if (g.label) at.out.push(`${pad}group ${q(g.label)}`);
			for (const k of g.components)
				lines(k, at.depth + (g.label ? 2 : 1), at.out);
		}
	},
	[C.MENU_ACTION_ITEM]: (c, at) => {
		at.out.push(
			`${at.pad}item ${MENU_ITEM_STYLE[c.style ?? 1] ?? c.style}${emoji(c.emoji)} ${q(c.label ?? "")}${c.description ? ` (${q(c.description)})` : ""}${attrs(c)}`,
		);
	},
	[C.COLOR_PICKER]: (c, at) => {
		at.out.push(
			`${at.pad}color${attrs(c)}${typeof c.default === "number" ? ` #${c.default.toString(16).padStart(6, "0")}` : ""}${c.required === false ? " optional" : ""}`,
		);
	},
	[C.LABEL]: (c, at) => {
		at.out.push(
			`${at.pad}label ${q(c.label ?? "")}${c.description ? ` (${q(c.description)})` : ""}`,
		);
		if (c.component) lines(c.component, at.depth + 1, at.out);
	},
};

/** A part this file doesn't know: its JSON, then what is inside it. */
function unknownLines(c: Component, at: At): void {
	const { components, ...rest } = c;
	at.out.push(`${at.pad}${JSON.stringify(rest)}`);
	kids(components, at);
}

function lines(c: Component, depth: number, out: string[], lead = ""): void {
	const at: At = { depth, out, pad: "  ".repeat(depth) + lead };
	const kind = SELECT_KIND[c.type];
	if (kind)
		return selectLines(
			c,
			kind === "string" ? "select" : `${kind}-select`,
			at,
		);
	(KINDS[c.type] ?? unknownLines)(c, at);
}

/** The message or modal as short indented lines (see the top of this file). */
export function compactText(doc: Doc): string {
	const out: string[] = [];
	if (isModal(doc)) {
		out.push(
			`modal ${q(doc.title)}${doc.custom_id ? ` #${doc.custom_id}` : ""}`,
		);
		for (const c of doc.components) lines(c, 1, out);
		return out.join("\n");
	}
	const flags = doc.flags ?? 0;
	const head = ["message"];
	if (flags & FLAG.V2) head.push("v2");
	if (flags & FLAG.EPHEMERAL) head.push("ephemeral");
	out.push(head.join(" "));
	if (doc.content) out.push(`  content ${q(doc.content)}`);
	for (const e of doc.embeds ?? []) out.push(`  embed ${JSON.stringify(e)}`);
	for (const c of doc.components ?? []) lines(c, 1, out);
	return out.join("\n");
}
