// A short, readable text form of a message or modal: one line per part, indented by what it's
// in. For pasting into a chat with someone (or a model) who wants the layout, not the raw JSON:
// it's a fraction of the JSON's length, and only goes one way (it isn't read back).

import { COMPONENT as C, FLAG, type Component } from "../../flow/view.ts";

type Message = {
	flags?: number;
	content?: string;
	embeds?: unknown[];
	components?: Component[];
};
type Modal = { title: string; custom_id?: string; components: Component[] };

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

function lines(c: Component, depth: number, out: string[], lead = ""): void {
	const pad = "  ".repeat(depth) + lead;
	const kids = (list: Component[] | undefined) => {
		for (const k of list ?? []) lines(k, depth + 1, out);
	};
	const sel = SELECTS[c.type];
	if (sel) {
		const range =
			c.min_values !== undefined || c.max_values !== undefined
				? ` pick=${c.min_values ?? 1}..${c.max_values ?? 1}`
				: "";
		out.push(
			`${pad}${sel}${c.placeholder ? ` ${q(c.placeholder)}` : ""}${attrs(c)}${range}`,
		);
		for (const o of c.options ?? [])
			out.push(
				`${"  ".repeat(depth + 1)}option${emoji(o.emoji)} ${q(o.label)}${o.value !== o.label ? ` =${q(o.value)}` : ""}${o.description ? ` (${q(o.description)})` : ""}${o.default ? " default" : ""}`,
			);
		return;
	}
	switch (c.type) {
		case C.ROW:
			out.push(`${pad}row`);
			kids(c.components);
			return;
		case C.BUTTON:
			out.push(
				`${pad}button ${STYLES[c.style ?? 2] ?? c.style}${emoji(c.emoji)}${c.label ? ` ${q(c.label)}` : ""}${attrs(c)}`,
			);
			return;
		case C.TEXT_DISPLAY:
			out.push(`${pad}text ${q(c.content ?? "")}`);
			return;
		case C.SECTION:
			out.push(`${pad}section`);
			kids(c.components);
			if (c.accessory) lines(c.accessory, depth + 1, out, "beside: ");
			return;
		case C.THUMBNAIL:
			out.push(
				`${pad}thumbnail ${c.media?.url ?? ""}${c.description ? ` ${q(c.description)}` : ""}${c.spoiler ? " spoiler" : ""}`,
			);
			return;
		case C.MEDIA_GALLERY:
			out.push(`${pad}gallery`);
			for (const i of c.items ?? [])
				out.push(
					`${"  ".repeat(depth + 1)}image ${i.media.url}${i.description ? ` ${q(i.description)}` : ""}${i.spoiler ? " spoiler" : ""}`,
				);
			return;
		case C.FILE:
			out.push(
				`${pad}file ${c.file?.url ?? ""}${c.spoiler ? " spoiler" : ""}`,
			);
			return;
		case C.SEPARATOR:
			out.push(
				`${pad}separator${c.spacing === 2 ? " large" : ""}${c.divider === false ? " invisible" : ""}`,
			);
			return;
		case C.CONTAINER:
			out.push(
				`${pad}container${c.accent_color != null ? ` #${c.accent_color.toString(16).padStart(6, "0")}` : ""}${c.spoiler ? " spoiler" : ""}`,
			);
			kids(c.components);
			return;
		case C.TEXT_INPUT:
			out.push(
				`${pad}input ${c.style === 2 ? "paragraph" : "short"}${c.label ? ` ${q(c.label)}` : ""}${attrs(c)}${c.placeholder ? ` placeholder=${q(c.placeholder)}` : ""}${c.required === false ? " optional" : ""}`,
			);
			return;
		case C.LABEL:
			out.push(
				`${pad}label ${q(c.label ?? "")}${c.description ? ` (${q(c.description)})` : ""}`,
			);
			if (c.component) lines(c.component, depth + 1, out);
			return;
		default: {
			const { components, ...rest } = c;
			out.push(`${pad}${JSON.stringify(rest)}`);
			kids(components);
		}
	}
}

/** The message or modal as short indented lines (see the top of this file). */
export function compactText(doc: Message | Modal): string {
	const out: string[] = [];
	if ("title" in doc) {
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
