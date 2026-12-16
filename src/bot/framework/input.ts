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
import type { ChannelId, RoleId, UserId } from "../../lib/snowflake";

/** A modal field's value, by the kind of its input. */
export type Field =
	| { kind: "text"; value: string }
	/** any select menu (`type`: which): option values, or ids */
	| { kind: "select"; type: SelectType; values: string[] }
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

/** A Field as stored (a refused form's draft, elements/form-drafts.ts). */
export const FIELD: Check<Field> = oneOf(
	object({ kind: literal("text"), value: string }),
	object({
		kind: literal("select"),
		type: oneOf(
			literal(d.ComponentType.StringSelect),
			literal(d.ComponentType.UserSelect),
			literal(d.ComponentType.RoleSelect),
			literal(d.ComponentType.MentionableSelect),
			literal(d.ComponentType.ChannelSelect),
		),
		values: arrayOf(string),
	}),
	object({ kind: literal("files"), values: arrayOf(string) }),
	object({ kind: literal("radio"), value: oneOf(string, nothing) }),
	object({ kind: literal("checkboxes"), values: arrayOf(string) }),
	object({ kind: literal("checkbox"), value: boolean }),
);

type Resolved = d.APIInteractionDataResolved;

type SelectType =
	| d.ComponentType.StringSelect
	| d.ComponentType.UserSelect
	| d.ComponentType.RoleSelect
	| d.ComponentType.MentionableSelect
	| d.ComponentType.ChannelSelect;

export class Input {
	/** what was chosen in the select that was used (empty for a modal) */
	readonly selected: readonly string[];
	/** a modal's fields, by their key (none for a select) */
	readonly fields: ReadonlyMap<string, Field>;
	private readonly resolved: Resolved;
	/** the type of the select that was used (none for a modal) */
	private readonly selectType?: SelectType;

	/** A select's press (its values and type) or a modal's submit (its fields), with what Discord resolved. */
	constructor(
		from: (
			| { select: { values: readonly string[]; type: SelectType } }
			| { fields: ReadonlyMap<string, Field> }
		) & { resolved?: Resolved },
	) {
		this.selected = "select" in from ? from.select.values : [];
		this.fields = "fields" in from ? from.fields : new Map();
		this.resolved = from.resolved ?? {};
		if ("select" in from) this.selectType = from.select.type;
	}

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
	/**
	 * The ids chosen in an entity select: the select that was used, or with `key` a
	 * modal's. They're Discord's ids of the select's kind, so they're branded here; a
	 * select of another type is a bug in the handler, and throws.
	 */
	channels(key?: string): ChannelId[] {
		return this.ids(key, d.ComponentType.ChannelSelect) as ChannelId[];
	}
	roles(key?: string): RoleId[] {
		return this.ids(key, d.ComponentType.RoleSelect) as RoleId[];
	}
	users(key?: string): UserId[] {
		return this.ids(key, d.ComponentType.UserSelect) as UserId[];
	}
	/**
	 * A mentionable select's ids, split: roles are the ids Discord resolved as roles, or
	 * that `isRole` says are (when Discord sent no resolved data); the rest are users.
	 */
	mentionables(
		isRole: (id: RoleId) => boolean,
		key?: string,
	): { roles: RoleId[]; users: UserId[] } {
		const ids = this.ids(key, d.ComponentType.MentionableSelect);
		const role = (id: string) => !!this.role(id) || isRole(id as RoleId);
		return {
			roles: ids.filter(role) as RoleId[],
			users: ids.filter((id) => !role(id)) as UserId[],
		};
	}
	private ids(key: string | undefined, type: SelectType): string[] {
		const { values, type: got } =
			key === undefined
				? { values: this.selected, type: this.selectType }
				: this.field(key, "select");
		if (got !== type)
			throw new Error(
				`${key ?? "the select"}: a select of type ${got ?? "none"}, not ${type}`,
			);
		return [...values];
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
			return { kind: "select", type: c.type, values: c.values };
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
			input: new Input({
				select: { values: data.values, type: data.component_type },
				resolved: resolvedOf(data),
			}),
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
		input: new Input({ fields, resolved: resolvedOf(i.data) }),
		parts,
	};
}

function resolvedOf(data: object): Resolved {
	return "resolved" in data && data.resolved ? data.resolved : {};
}
