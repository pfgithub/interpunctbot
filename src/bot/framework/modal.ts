// Modals with Discord's current components: labelled inputs (text, select menus, file
// uploads, radio groups, checkbox groups, checkboxes) and text blocks.
//
// The legacy modals (`modal({ title, fields })`, action rows of text inputs) keep their exact
// payload; `modal({ title, items })` builds a new one. Each labelled input has a key: its
// custom_id in the modal, and its name in `ctx.input` on submit. Text inputs' values are
// also appended to the custom_id's parts in order, as the legacy modals' are.

import * as d from "discord-api-types/v10";
import { toText, type Text } from "./markup";
import {
	checkCustomId,
	wireModal,
	wireSelect,
	type Modal,
	type Select,
} from "./message";

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
	? Omit<T, K>
	: never;

/** A select menu in a modal: its key is its custom_id, and it can't be disabled. */
export type ModalSelect = DistributiveOmit<
	Select<never>,
	"customId" | "disabled"
>;

export type ChoiceOption = {
	/** at most 100 characters, as `value` and `description` */
	label: string;
	value: string;
	description?: string;
	default?: boolean;
};

export type ModalInput =
	| {
			type: "textInput";
			style?: "short" | "paragraph";
			value?: string;
			placeholder?: string;
			required?: boolean;
			minLength?: number;
			maxLength?: number;
	  }
	| ModalSelect
	| {
			type: "fileUpload";
			/** 0–10 files (Discord's default: 1 and 1) */
			min?: number;
			max?: number;
			required?: boolean;
			/** "image", "video", "audio" or an extension like ".png" */
			fileTypes?: ("image" | "video" | "audio" | `.${string}`)[];
	  }
	/** one choice of 2–10 */
	| { type: "radioGroup"; options: ChoiceOption[]; required?: boolean }
	/** any of 1–10 */
	| {
			type: "checkboxGroup";
			options: ChoiceOption[];
			min?: number;
			max?: number;
			required?: boolean;
	  }
	/** one box (it can't be required: use a checkbox group of one for that) */
	| { type: "checkbox"; default?: boolean };

export type ModalItem =
	| { type: "text"; text: Text }
	| {
			type: "label";
			/** at most 45 characters */
			label: string;
			/** at most 100 characters */
			description?: string;
			/** its custom_id, and its name in ctx.input */
			key: string;
			input: ModalInput;
	  };

/** A labelled input. */
export function labelled(spec: {
	label: string;
	description?: string;
	key: string;
	input: ModalInput;
}): ModalItem {
	return { type: "label", ...spec };
}

/** A block of markdown in a modal; a string is escaped. */
export function modalText(text: string | Text): ModalItem {
	return { type: "text", text: toText(text) };
}

type WithoutType<T> = T extends unknown ? Omit<T, "type"> : never;
type InputOf<T extends ModalInput["type"]> = WithoutType<
	Extract<ModalInput, { type: T }>
>;

export function textInput(spec: InputOf<"textInput"> = {}): ModalInput {
	return { type: "textInput", ...spec };
}
export function fileUpload(spec: InputOf<"fileUpload"> = {}): ModalInput {
	return { type: "fileUpload", ...spec };
}
export function radioGroup(spec: InputOf<"radioGroup">): ModalInput {
	return { type: "radioGroup", ...spec };
}
export function checkboxGroup(spec: InputOf<"checkboxGroup">): ModalInput {
	return { type: "checkboxGroup", ...spec };
}
export function checkbox(spec: InputOf<"checkbox"> = {}): ModalInput {
	return { type: "checkbox", ...spec };
}
/** Any select menu in a modal: `selectInput({ type: "roleSelect", max: 3 })`. */
export function selectInput(spec: ModalSelect): ModalInput {
	return spec;
}

// Discord's limits (components/reference.mdx)
const LIMITS = {
	title: 45,
	items: 5,
	label: 45,
	description: 100,
	options: 10,
	text: 4000,
};

function check(what: string, length: number, max: number) {
	if (length > max) throw new Error(`modal ${what} longer than ${max}`);
}

function choices(options: ChoiceOption[]) {
	check("options", options.length, LIMITS.options);
	return options.map((o) => ({
		value: o.value,
		label: o.label,
		...(o.description === undefined ? {} : { description: o.description }),
		...(o.default === undefined ? {} : { default: o.default }),
	}));
}

function wireInput(input: ModalInput, key: string): d.APIComponentInLabel {
	const T = d.ComponentType;
	const optional = <K extends string, V>(k: K, v: V | undefined) =>
		(v === undefined ? {} : { [k]: v }) as { [P in K]?: V };
	switch (input.type) {
		case "textInput":
			return {
				type: T.TextInput,
				custom_id: key,
				style:
					input.style === "paragraph"
						? d.TextInputStyle.Paragraph
						: d.TextInputStyle.Short,
				...optional("value", input.value),
				...optional("placeholder", input.placeholder),
				...optional("required", input.required),
				...optional("min_length", input.minLength),
				...optional("max_length", input.maxLength),
			};
		case "fileUpload":
			return {
				type: T.FileUpload,
				custom_id: key,
				...optional("min_values", input.min),
				...optional("max_values", input.max),
				...optional("required", input.required),
				...optional("file_types", input.fileTypes),
			};
		case "radioGroup":
			if (input.options.length < 2)
				throw new Error("a radio group has 2 to 10 options");
			return {
				type: T.RadioGroup,
				custom_id: key,
				options: choices(input.options),
				...optional("required", input.required),
			};
		case "checkboxGroup":
			return {
				type: T.CheckboxGroup,
				custom_id: key,
				options: choices(input.options),
				...optional("min_values", input.min),
				...optional("max_values", input.max),
				...optional("required", input.required),
			};
		case "checkbox":
			return {
				type: T.Checkbox,
				custom_id: key,
				...optional("default", input.default),
			};
		default:
			return wireSelect({ ...input, customId: key }, key);
	}
}

/** A modal as Discord's JSON: the legacy action rows of text inputs, or labels and text. */
export function wireAnyModal(
	m: Modal,
): d.APIModalInteractionResponseCallbackData {
	const items = m.items;
	if (items === undefined) return wireModal(m);
	check("title", m.title.length, LIMITS.title);
	if (items.length < 1 || items.length > LIMITS.items)
		throw new Error(`a modal has 1 to ${LIMITS.items} items`);
	const keys = new Set<string>();
	let text = 0;
	const components = items.map(
		(item): d.APIModalInteractionResponseCallbackComponent => {
			if (item.type === "text") {
				text += item.text.markdown.length;
				return {
					type: d.ComponentType.TextDisplay,
					content: item.text.markdown,
				};
			}
			check("label", item.label.length, LIMITS.label);
			check(
				"description",
				item.description?.length ?? 0,
				LIMITS.description,
			);
			checkCustomId(item.key);
			if (keys.has(item.key))
				throw new Error(`modal key used twice: ${item.key}`);
			keys.add(item.key);
			return {
				type: d.ComponentType.Label,
				label: item.label,
				...(item.description === undefined
					? {}
					: { description: item.description }),
				component: wireInput(item.input, item.key),
			};
		},
	);
	check("text", text, LIMITS.text);
	return { custom_id: checkCustomId(m.customId), title: m.title, components };
}
