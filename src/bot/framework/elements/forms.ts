// Kept forms: every form the bot opens is stored (an `elements` row of kind KEPTFORM: who it
// was opened for and its JSON) and its custom_id names the row (`…|~~f<id>`). A submit
// answered with a refusal (an error or a warning) stores what was typed in the row and its
// answer gets "Keep editing" (`KEEPEDIT|<id>`), which opens the same form again with it. So a
// form that can't do what it was given (a message too long to send, a ticket that can't
// open) doesn't lose what was typed; a form that stores a setting saves it instead
// (plans/framework.md, Modals). A submit that isn't refused deletes the row; an unsent form's
// row is purged as any element's (src/jobs/retention.ts).

import * as d from "discord-api-types/v10";
import { MAX_CUSTOM_ID } from "../limits";
import { checkCustomId } from "../message";
import type { Field } from "../input";
import type { Response } from "../response";
import { isLayout } from "../view";
import type { Catalog } from "../i18n";
import type { ElementStore } from "./store";

const FORM_KIND = "KEPTFORM";
/** The custom_id prefix of "Keep editing"; no route may take it (feature.ts). */
export const FORM_PREFIX = "KEEPEDIT";
const FORM_PART = "|~~f";
/** The longest row id a custom_id makes room for, in base 36 (36^12 is past any id). */
const MAX_ID_LENGTH = 12;

type Wire = d.APIModalInteractionResponseCallbackData;

/** A kept form's row: who it was opened for, the form, and what was typed when refused. */
type Kept = { user: string; modal: Wire; typed?: [string, Field][] };

/**
 * The form, stored for `user`, with its custom_id naming the row; as it is when that
 * wouldn't fit in a custom_id.
 */
export async function keepForm(
	store: ElementStore,
	user: string,
	now: number,
	modal: Wire,
): Promise<Wire> {
	if (
		modal.custom_id.length + FORM_PART.length + MAX_ID_LENGTH >
		MAX_CUSTOM_ID
	)
		return modal;
	const kept: Kept = { user, modal };
	const id = await store.insert(FORM_KIND, kept, now);
	return {
		...modal,
		custom_id: checkCustomId(modal.custom_id + FORM_PART + id.toString(36)),
	};
}

/** A modal's custom_id without the kept form's row, and that row's id. */
export function splitForm(customId: string): {
	customId: string;
	form?: number;
} {
	const at = customId.lastIndexOf(FORM_PART);
	if (at < 0) return { customId };
	const form = parseInt(customId.slice(at + FORM_PART.length), 36);
	return Number.isSafeInteger(form)
		? { customId: customId.slice(0, at), form }
		: { customId };
}

/** Whether an answer refuses what was submitted. */
function refusal(r: Response): boolean {
	return (
		r.kind === "error" ||
		(r.kind === "reply" &&
			!r.saved &&
			(r.tone === "warning" || r.tone === "error"))
	);
}

/**
 * The first answer to a kept form's submit: a refusal keeps what was typed and gets "Keep
 * editing"; any other answer is the form done with, and its row goes.
 */
export async function answerKept(
	store: ElementStore,
	t: Catalog,
	form: number,
	user: string,
	typed: ReadonlyMap<string, Field> | undefined,
	r: Response,
	now: number,
): Promise<Response> {
	const row = await store.load(form);
	const kept = row?.kind === FORM_KIND ? (row.state as Kept) : undefined;
	if (!kept || kept.user !== user) return r;
	// nothing typed (choices alone) is quick to choose again
	const wrote = [...(typed?.values() ?? [])].some(
		(f) => f.kind === "text" && f.value.trim() !== "",
	);
	if (!refusal(r) || !typed || !wrote) {
		await store.delete(form);
		return r;
	}
	await store.replace(form, { ...kept, typed: [...typed] }, now);
	return withKeepEditing(t, r, FORM_PREFIX + "|" + form.toString(36));
}

/**
 * "Keep editing": the form opened again with what was typed, for whom it was opened;
 * undefined when its row is gone or someone else's.
 */
export async function reopenForm(
	store: ElementStore,
	customId: string,
	user: string,
): Promise<Wire | undefined> {
	const form = parseInt(customId.slice(FORM_PREFIX.length + 1), 36);
	if (!Number.isSafeInteger(form)) return undefined;
	const row = await store.load(form);
	const kept = row?.kind === FORM_KIND ? (row.state as Kept) : undefined;
	if (!kept || kept.user !== user) return undefined;
	const typed = new Map(kept.typed ?? []);
	return {
		...kept.modal,
		custom_id: kept.modal.custom_id + FORM_PART + form.toString(36),
		components: kept.modal.components.map((c) =>
			c.type === d.ComponentType.Label
				? {
						...c,
						component: filled(
							c.component,
							typed.get(c.component.custom_id),
						),
					}
				: c,
		),
	};
}

type Input = Extract<
	Wire["components"][number],
	{ type: d.ComponentType.Label }
>["component"];

/** An input with what was typed in it; mentionable selects and uploads start empty again. */
function filled(input: Input, f: Field | undefined): Input {
	if (!f) return input;
	const T = d.ComponentType;
	switch (input.type) {
		case T.TextInput:
			return f.kind === "text" ? { ...input, value: f.value } : input;
		case T.StringSelect:
			return f.kind === "select"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: f.values.includes(o.value),
						})),
					}
				: input;
		case T.UserSelect:
		case T.RoleSelect:
		case T.ChannelSelect: {
			if (f.kind !== "select") return input;
			const type =
				input.type === T.UserSelect
					? d.SelectMenuDefaultValueType.User
					: input.type === T.RoleSelect
						? d.SelectMenuDefaultValueType.Role
						: d.SelectMenuDefaultValueType.Channel;
			return {
				...input,
				default_values: f.values.map((id) => ({ id, type })),
			} as Input;
		}
		case T.RadioGroup:
			return f.kind === "radio"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: o.value === f.value,
						})),
					}
				: input;
		case T.CheckboxGroup:
			return f.kind === "checkboxes"
				? {
						...input,
						options: input.options.map((o) => ({
							...o,
							default: f.values.includes(o.value),
						})),
					}
				: input;
		case T.Checkbox:
			return f.kind === "checkbox"
				? { ...input, default: f.value }
				: input;
		default:
			return input;
	}
}

/** The refusal, private, with "Keep editing" under it. */
function withKeepEditing(t: Catalog, r: Response, buttonId: string): Response {
	const keep = {
		type: "button" as const,
		label: t.framework.stale.keepEditing,
		style: "primary" as const,
		customId: checkCustomId(buttonId),
	};
	const answer: Extract<Response, { kind: "reply" }> =
		r.kind === "error"
			? {
					kind: "reply",
					message: { text: r.error.text, rows: r.error.rows },
					visibility: "private",
					tone: "error",
				}
			: (r as Extract<Response, { kind: "reply" }>);
	const m = answer.message;
	return {
		...answer,
		message: isLayout(m)
			? { ...m, layout: [...m.layout, { type: "row", row: [keep] }] }
			: { ...m, rows: [...(m.rows ?? []), [keep]] },
	};
}
