// The popover's controls (page.ts): each kind of field's HTML, from the part's values.

import type { Component } from "../../../sim/flow/view.ts";
import { escapeHtml } from "../markdown.ts";
import { valueAt, type Json } from "./paths.ts";

/** One value of a part the popover edits. */
export type Field = {
	/** the value's path under the part */
	k: string;
	label: string;
	hint?: string;
	/** sets the value itself (then the popover is drawn again) */
	set?: (node: Json, value: unknown) => void;
} & (
	| { kind: "text" | "area"; max?: number; placeholder?: string }
	| { kind: "number" | "emoji" | "color" }
	| {
			kind: "check";
			/** a check that is on when the key is missing (Discord's default) */
			on?: boolean;
			/** a check stored as true and false, not true and missing */
			keep?: boolean;
			/** a flag's bit (k: "flags") */
			bit?: number;
	  }
	| { kind: "choice"; choices: [number | string, string][] }
	| {
			kind: "list";
			/** the list's columns */
			cols: {
				k: string;
				label: string;
				kind: "text" | "check" | "emoji";
			}[];
			/** a new item */
			blank: () => Json;
	  }
);

function emojiText(e: unknown): string {
	if (!e || typeof e !== "object") return "";
	const { id, name, animated } = e as Component["emoji"] & object;
	return id ? `<${animated ? "a" : ""}:${name ?? "_"}:${id}>` : (name ?? "");
}

export function parseEmoji(s: string): Component["emoji"] | undefined {
	const t = s.trim();
	if (!t) return undefined;
	const custom = /^<(a?):(\w+):(\d+)>$/.exec(t);
	return custom
		? {
				name: custom[2],
				id: custom[3],
				...(custom[1] ? { animated: true } : {}),
			}
		: { name: t };
}

/** The accent colours on offer: the bot's (blurple, green, the warning orange, the
 * destructive red) and more of Discord's, so messages use the same few. */
const ACCENTS: [number, string][] = [
	[0x5865f2, "Blurple"],
	[0x3498db, "Blue"],
	[0x1abc9c, "Teal"],
	[0x23a55a, "Green"],
	[0xf0b232, "Yellow"],
	[0xc46800, "Orange (warnings)"],
	[0xda373c, "Red (destructive)"],
	[0xeb459e, "Fuchsia"],
	[0x9b59b6, "Purple"],
	[0x80848e, "Grey"],
];

function hex(n: unknown): string {
	return typeof n === "number"
		? `#${n.toString(16).padStart(6, "0")}`
		: "#5865f2";
}

/** A value as a text box shows it: a string as it is, anything else as JSON. */
function shown(x: unknown): string {
	if (x == null) return "";
	return typeof x === "string" ? x : JSON.stringify(x);
}

/** Whether a check field is ticked: its flag's bit, else on unless false (`on`), else true. */
function isChecked(f: Extract<Field, { kind: "check" }>, v: unknown): boolean {
	if (f.bit) return (((v as number | undefined) ?? 0) & f.bit) !== 0;
	return f.on ? v !== false : v === true;
}

/** How many lines a text area shows: its text's, and one more, from 3 to 12. */
function areaRows(v: unknown): number {
	const lines = String((v as string | undefined) ?? "").split("\n").length;
	return Math.min(12, Math.max(3, lines + 1));
}

/** Field `f`'s control (the `i`th in the popover) for `node`'s value. */
export function control(f: Field, i: number, node: unknown): string {
	const v = valueAt(f.k, node);
	const attr = `data-f="${i}"`;
	const str = (x: unknown) => escapeHtml(shown(x));
	switch (f.kind) {
		case "text":
			return `<input type="text" ${attr} value="${str(v)}"${f.max ? ` maxlength="${f.max}"` : ""} placeholder="${str(f.placeholder)}">`;
		case "area":
			return `<textarea ${attr} rows="${areaRows(v)}"${f.max ? ` maxlength="${f.max}"` : ""}>${str(v)}</textarea>`;
		case "number":
			return `<input type="number" ${attr} value="${str(v)}" min="0">`;
		case "emoji":
			return `<input type="text" ${attr} value="${str(emojiText(v))}" placeholder="👋 or <:name:id>">`;
		case "check": {
			return `<input type="checkbox" ${attr}${isChecked(f, v) ? " checked" : ""}>`;
		}
		case "choice": {
			const cur =
				f.k === "accessory" ? (v as Component | undefined)?.type : v;
			return `<select ${attr}>${f.choices.map(([val, label]) => `<option value="${val}"${val === cur || (cur === undefined && val === f.choices[0]?.[0]) ? " selected" : ""}>${escapeHtml(label)}</option>`).join("")}</select>`;
		}
		case "color": {
			const cur = typeof v === "number" ? v : undefined;
			const custom =
				cur !== undefined && !ACCENTS.some(([c]) => c === cur);
			const swatch = (c: number, name: string) =>
				`<button type="button" class="swatch${c === cur ? " on" : ""}" ${attr} data-color="${c}" title="${name}" style="--c:${hex(c)}"></button>`;
			const none = `<button type="button" class="swatch none${cur === undefined ? " on" : ""}" ${attr} data-color="none" title="None"></button>`;
			return `<div class="swatches">${none}${ACCENTS.map(([c, name]) => swatch(c, name)).join("")}<label class="swatch custom${custom ? " on" : ""}" title="Custom colour"${custom ? ` style="--c:${hex(cur)}"` : ""}><input type="color" ${attr} value="${hex(cur)}"></label></div>`;
		}
		case "list": {
			const list = (v as Json[] | undefined) ?? [];
			return `<div class="ef-list">${list
				.map(
					(item, j) =>
						`<div class="ef-item">${f.cols
							.map((col) => {
								const cv = valueAt(col.k, item);
								const a = `${attr} data-j="${j}" data-col="${escapeHtml(col.k)}"`;
								return col.kind === "check"
									? `<label class="ef-check"><input type="checkbox" ${a}${cv === true ? " checked" : ""}> ${escapeHtml(col.label)}</label>`
									: `<input type="text" ${a} placeholder="${escapeHtml(col.label)}" value="${str(col.kind === "emoji" ? emojiText(cv) : cv)}">`;
							})
							.join(
								"",
							)}<span class="ef-item-tools"><button data-f="${i}" data-j="${j}" data-op="up" title="Move up">↑</button><button data-f="${i}" data-j="${j}" data-op="down" title="Move down">↓</button><button data-f="${i}" data-j="${j}" data-op="del" title="Remove">✕</button></span></div>`,
				)
				.join(
					"",
				)}<button data-f="${i}" data-op="add">+ Add</button></div>`;
		}
	}
}
