// A short, readable text form of a message or modal: one line per part, indented by what it's
// in. For pasting into a chat with someone (or a model) who wants the layout, not the raw JSON:
// it's a fraction of the JSON's length, and only goes one way (it isn't read back).

import {
	COMPONENT as C,
	FLAG,
	type Component,
} from "../../../sim/flow/view.ts";
import { isModal, type Doc } from "./model.ts";

const STYLES = [
	"",
	"primary",
	"secondary",
	"success",
	"danger",
	"link",
	"premium",
];
const SELECTS: Record<number, string> = {
	[C.STRING_SELECT]: "select",
	[C.USER_SELECT]: "user-select",
	[C.ROLE_SELECT]: "role-select",
	[C.MENTIONABLE_SELECT]: "mentionable-select",
	[C.CHANNEL_SELECT]: "channel-select",
};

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
			`${at.pad}button ${STYLES[c.style ?? 2] ?? c.style}${emoji(c.emoji)}${c.label ? ` ${q(c.label)}` : ""}${attrs(c)}`,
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
				`${"  ".repeat(at.depth + 1)}image ${i.media.url}${i.description ? ` ${q(i.description)}` : ""}${i.spoiler ? " spoiler" : ""}`,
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
	const sel = SELECTS[c.type];
	if (sel) return selectLines(c, sel, at);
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
