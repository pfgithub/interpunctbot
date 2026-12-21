// What Discord sends back when a form (a modal) is submitted, from the modal the bot sent
// and the answers a flow step gives by field label.

import { COMPONENT, type Component } from "./view.ts";

/**
 * What Discord sends back for a modal's components: each text input, select, radio
 * group, checkbox (group), color picker (`#RRGGBB`, or "" for none) and upload with its
 * answer (`answers` keyed by the field's label or custom_id); fields not answered keep
 * their prefilled value.
 */
export function modalAnswers(
	components: Component[],
	answers: Record<string, string | boolean | string[]>,
	hooks: {
		/** an upload field's file: returns the attachment's id */
		attach?: (filename: string) => string;
		/** a user's, role's or channel's name in an entity select: returns its id */
		entity?: (type: number, name: string) => string;
	} = {},
): unknown[] {
	const attach = hooks.attach ?? ((f: string) => f);
	const entity = hooks.entity ?? ((_t: number, n: string) => n);
	const used = new Set<string>();
	const answer = (input: Component, label: string | undefined) => {
		const key = [label, input.custom_id].find(
			(k) => k !== undefined && Object.hasOwn(answers, k),
		);
		if (key === undefined) return undefined;
		used.add(key);
		// eslint-disable-next-line local/no-proto-key-lookup -- an own key (Object.hasOwn above)
		return answers[key];
	};
	const missing: string[] = [];
	const field = (input: Component, label: string | undefined) => {
		const out = fieldValue(input, label);
		// Discord's client doesn't submit a form with a required field empty
		const v = out as { value?: unknown; values?: unknown[] };
		const empty =
			"values" in v
				? v.values!.length === 0
				: v.value === "" || v.value == null;
		if (
			empty &&
			input.required !== false &&
			input.type !== COMPONENT.CHECKBOX &&
			input.type !== COMPONENT.TEXT_DISPLAY
		)
			missing.push(label ?? input.custom_id ?? "?");
		return out;
	};
	const fieldValue = (input: Component, label: string | undefined) => {
		const a = answer(input, label);
		const base = { type: input.type, custom_id: input.custom_id };
		switch (input.type) {
			case COMPONENT.TEXT_INPUT:
				return { ...base, value: String(a ?? input.value ?? "") };
			case COMPONENT.CHECKBOX:
				return {
					...base,
					value:
						a === undefined
							? !!input.value
							: a === true || a === "true",
				};
			case COMPONENT.FILE_UPLOAD: {
				const files = a === undefined ? [] : [a].flat().map(String);
				return { ...base, values: files.map(attach) };
			}
			case COMPONENT.COLOR_PICKER:
				return {
					...base,
					value:
						a === undefined
							? typeof input.default === "number"
								? input.default
								: null
							: colorAnswer(a),
				};
			case COMPONENT.RADIO_GROUP: {
				const o = (input.options ?? []).find(
					(x) => x.label === a || x.value === a,
				);
				return { ...base, value: o?.value ?? null };
			}
			default: {
				// not answered: an entity select keeps its defaults, as in Discord
				if (a === undefined && input.default_values)
					return {
						...base,
						values: input.default_values.map((v) => v.id),
					};
				// and a select of options keeps the ones chosen to start with
				if (a === undefined && input.options?.some((o) => o.default))
					return {
						...base,
						values: input.options
							.filter((o) => o.default)
							.map((o) => o.value),
					};
				const chosen = a === undefined ? [] : [a].flat().map(String);
				const values = input.options
					? chosen.map(
							(c) =>
								input.options!.find(
									(x) => x.label === c || x.value === c,
								)?.value ?? c,
						)
					: chosen.map((c) => entity(input.type, c));
				return { ...base, values };
			}
		}
	};
	const out = components.flatMap((c, i): unknown[] => {
		if (c.type === COMPONENT.ROW)
			return [
				{
					type: COMPONENT.ROW,
					components: (c.components ?? []).map((x) =>
						field(x, x.label),
					),
				},
			];
		if (c.type === COMPONENT.LABEL && c.component)
			return [
				{
					type: COMPONENT.LABEL,
					id: i * 2 + 1,
					component: {
						id: i * 2 + 2,
						...field(c.component, c.label),
					},
				},
			];
		return [];
	});
	const unknown = Object.keys(answers).filter((k) => !used.has(k));
	if (unknown.length) {
		const fields = components.flatMap((c) =>
			c.type === COMPONENT.LABEL
				? [c.label]
				: (c.components ?? []).map((x) => x.label ?? x.custom_id),
		);
		throw new Error(
			`the form has no field ${unknown.join(", ")} (it has ${fields.join(", ")})`,
		);
	}
	if (missing.length)
		throw new Error(
			`${missing.map((m) => `"${m}"`).join(", ")} required: Discord won't submit the form without ${missing.length === 1 ? "it" : "them"}`,
		);
	return out;
}

/** A color as a flow writes it (`#57F287`, `57f287`; "" for none), as Discord sends it. */
function colorAnswer(a: string | boolean | string[]): number | null {
	const hex = String(a).trim().replace(/^#/, "");
	if (hex === "") return null;
	if (!/^[0-9a-f]{6}$/i.test(hex))
		throw new Error(`a color picker's answer is #RRGGBB, not ${String(a)}`);
	return parseInt(hex, 16);
}
