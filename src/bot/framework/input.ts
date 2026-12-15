// What a select press or a modal submit carries, for handlers: `ctx.input`.
//
// A select's chosen values and a modal's text inputs are also appended to the custom_id's
// parts (elements' decode, routes' parse), which is enough for most handlers. `ctx.input`
// has all of it typed, with what Discord resolved the ids to: users, members, roles and
// channels for entity selects, attachments for file uploads.

import * as d from "discord-api-types/v10";
import { ownGet } from "../../lib/safekeys";
import {
	arrayOf,
	boolean,
	literal,
	object,
	oneOf,
	string,
	type Check,
} from "../../db/stored-json";

/** A modal field's value, by the kind of its input. */
export type Field =
	| { kind: "text"; value: string }
	/** any select menu: option values, or ids */
	| { kind: "select"; values: string[] }
	/** attachment ids (`Input.files` gives the attachments) */
	| { kind: "files"; values: string[] }
	| { kind: "radio"; value: string | null }
	| { kind: "checkboxes"; values: string[] }
	| { kind: "checkbox"; value: boolean };

/** null, as a radio with nothing chosen stores it (a missing value reads the same) */
const nothing: Check<null> = (v, path, problems) => {
	if (v == null) return null;
	problems.push(`${path}: not null`);
	return undefined;
};

/** A Field as stored (a refused form's draft, elements.ts). */
export const FIELD: Check<Field> = oneOf(
	object({ kind: literal("text"), value: string }),
	object({ kind: literal("select"), values: arrayOf(string) }),
	object({ kind: literal("files"), values: arrayOf(string) }),
	object({ kind: literal("radio"), value: oneOf(string, nothing) }),
	object({ kind: literal("checkboxes"), values: arrayOf(string) }),
	object({ kind: literal("checkbox"), value: boolean }),
);

type Resolved = d.APIInteractionDataResolved;

export class Input {
	constructor(
		/** what was chosen in the select that was used (empty for a modal) */
		readonly selected: readonly string[],
		/** a modal's fields, by their key */
		readonly fields: ReadonlyMap<string, Field>,
		private readonly resolved: Resolved = {},
	) {}

	private field<K extends Field["kind"]>(
		key: string,
		kind: K,
	): Extract<Field, { kind: K }> {
		const f = this.fields.get(key);
		if (f?.kind !== kind)
			throw new Error(
				`modal field ${key}: ${f ? f.kind : "missing"}, not ${kind}`,
			);
		return f as Extract<Field, { kind: K }>;
	}

	text(key: string): string {
		return this.field(key, "text").value;
	}
	/** a select menu's chosen values */
	chosen(key: string): string[] {
		return this.field(key, "select").values;
	}
	/** a radio group's choice; null if nothing was chosen */
	choice(key: string): string | null {
		return this.field(key, "radio").value;
	}
	/** a checkbox group's ticked values */
	ticked(key: string): string[] {
		return this.field(key, "checkboxes").values;
	}
	checked(key: string): boolean {
		return this.field(key, "checkbox").value;
	}
	/** a file upload's files */
	files(key: string): d.APIAttachment[] {
		return this.field(key, "files").values.flatMap((id) => {
			const a = ownGet(this.resolved.attachments ?? {}, id);
			return a ? [a] : [];
		});
	}

	user(id: string): d.APIUser | undefined {
		return ownGet(this.resolved.users ?? {}, id);
	}
	/** a chosen user's member data in this guild (no `user` field: see user()) */
	member(id: string): d.APIInteractionDataResolvedGuildMember | undefined {
		return ownGet(this.resolved.members ?? {}, id);
	}
	role(id: string): d.APIRole | undefined {
		return ownGet(this.resolved.roles ?? {}, id);
	}
	channel(id: string): d.APIInteractionDataResolvedChannel | undefined {
		return ownGet(this.resolved.channels ?? {}, id);
	}
}

function fieldOf(c: d.ModalSubmitComponent): Field | undefined {
	const T = d.ComponentType;
	switch (c.type) {
		case T.TextInput:
			return { kind: "text", value: c.value };
		case T.StringSelect:
		case T.UserSelect:
		case T.RoleSelect:
		case T.MentionableSelect:
		case T.ChannelSelect:
			return { kind: "select", values: c.values };
		case T.FileUpload:
			return { kind: "files", values: c.values };
		case T.RadioGroup:
			return { kind: "radio", value: c.value };
		case T.CheckboxGroup:
			return { kind: "checkboxes", values: c.values };
		case T.Checkbox:
			return { kind: "checkbox", value: c.value };
		default:
			return undefined;
	}
}

/**
 * The input of a select press or a modal submit, and the strings appended to the custom_id's
 * parts: a select's values, or a modal's text inputs in order (the legacy modals' contract;
 * other modal inputs are only on the Input). Undefined for other interactions.
 */
export function readInput(
	i: d.APIInteraction,
): { input: Input; parts: string[] } | undefined {
	if (i.type === d.InteractionType.MessageComponent) {
		const data = i.data;
		if (!("values" in data)) return undefined;
		return {
			input: new Input(data.values, new Map(), resolvedOf(data)),
			parts: data.values,
		};
	}
	if (i.type !== d.InteractionType.ModalSubmit) return undefined;
	const fields = new Map<string, Field>();
	const parts: string[] = [];
	for (const top of i.data.components) {
		const inputs =
			top.type === d.ComponentType.ActionRow
				? top.components
				: top.type === d.ComponentType.Label
					? [top.component]
					: [];
		for (const c of inputs) {
			const f = fieldOf(c);
			if (!f) continue;
			fields.set(c.custom_id, f);
			if (f.kind === "text") parts.push(f.value);
		}
	}
	return {
		input: new Input([], fields, resolvedOf(i.data)),
		parts,
	};
}

function resolvedOf(data: object): Resolved {
	return "resolved" in data && data.resolved ? data.resolved : {};
}
