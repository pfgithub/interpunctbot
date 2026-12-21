// Modals with Discord's current components: labelled inputs (text, select menus, file
// uploads, radio groups, checkbox groups, checkboxes, color pickers) and text blocks.
//
// Each labelled input has a key: its custom_id in the modal, and its name in `ctx.input` on
// submit. Text inputs' values are also appended to the custom_id's parts in order.

import * as d from "discord-api-types/v10";
import type { Text } from "./markup";
import { Plain, textOf, type PlainLike, type TextLike } from "./i18n";
import { markdownField, plainField } from "./wire-text";
import {
	checkCustomId,
	wireSelect,
	type DistributiveOmit,
	type Modal,
	type Select,
	type WithoutType,
} from "./message";
import { MODAL_LIMITS } from "./limits";
import { optional } from "../../lib/optional";

/** A select menu in a modal: its key is its custom_id, and it can't be disabled. */
export type ModalSelect = DistributiveOmit<
	Select<never>,
	"customId" | "disabled"
>;

export type ChoiceOption = {
	/** at most 100 characters, as `value` and `description` */
	label: PlainLike;
	value: string;
	description?: PlainLike;
	default?: boolean;
};

export type ModalInput =
	| {
			type: "textInput";
			style?: "short" | "paragraph";
			/** what it starts with: a catalog text, or the user's own */
			value?: Plain | string;
			placeholder?: PlainLike;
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
	| { type: "checkbox"; default?: boolean }
	/** a color, 0xRRGGBB; not required: it may be left empty */
	| { type: "colorPicker"; default?: number; required?: boolean };

export type ModalItem =
	| { type: "text"; text: Text }
	| {
			type: "label";
			/** at most 45 characters */
			label: PlainLike;
			/** at most 100 characters */
			description?: PlainLike;
			/** its custom_id, and its name in ctx.input */
			key: string;
			input: ModalInput;
	  };

/** A labelled input. */
export function labelled(spec: {
	label: PlainLike;
	description?: PlainLike;
	key: string;
	input: ModalInput;
}): ModalItem {
	return { type: "label", ...spec };
}

/** A block of markdown in a modal; a string is escaped. */
export function modalText(text: TextLike): ModalItem {
	return { type: "text", text: textOf(text) };
}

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
export function colorPicker(spec: InputOf<"colorPicker"> = {}): ModalInput {
	return { type: "colorPicker", ...spec };
}
/** Any select menu in a modal: `selectInput({ type: "roleSelect", max: 3 })`. */
export function selectInput(spec: ModalSelect): ModalInput {
	return spec;
}

function check(what: string, length: number, max: number) {
	if (length > max) throw new Error(`modal ${what} longer than ${max}`);
}

function choices(options: ChoiceOption[]) {
	check("options", options.length, MODAL_LIMITS.options);
	return options.map((o) => ({
		value: o.value,
		...plainField("label", o.label),
		...plainField("description", o.description),
		...optional("default", o.default),
	}));
}

function wireInput(input: ModalInput, key: string): d.APIComponentInLabel {
	const T = d.ComponentType;
	switch (input.type) {
		case "textInput":
			return {
				type: T.TextInput,
				custom_id: key,
				style:
					input.style === "paragraph"
						? d.TextInputStyle.Paragraph
						: d.TextInputStyle.Short,
				...(input.value instanceof Plain
					? plainField("value", input.value)
					: optional("value", input.value)),
				...plainField("placeholder", input.placeholder),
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
		case "colorPicker":
			if (
				input.default !== undefined &&
				!(
					Number.isInteger(input.default) &&
					input.default >= 0 &&
					input.default <= 0xffffff
				)
			)
				throw new Error("a color picker's default is 0 to 0xffffff");
			return {
				type: T.ColorPicker,
				custom_id: key,
				...optional("default", input.default),
				...optional("required", input.required),
			};
		default:
			return wireSelect({ ...input, customId: key }, key);
	}
}

/** A modal as Discord's JSON: labels and text. */
export function wireModal(m: Modal): d.APIModalInteractionResponseCallbackData {
	const items = m.items;
	const title = plainField("title", m.title);
	check("title", title.title.length, MODAL_LIMITS.title);
	if (items.length < 1 || items.length > MODAL_LIMITS.items)
		throw new Error(`a modal has 1 to ${MODAL_LIMITS.items} items`);
	const keys = new Set<string>();
	let text = 0;
	const components = items.map(
		(item): d.APIModalInteractionResponseCallbackComponent => {
			if (item.type === "text") {
				const content = markdownField("content", item.text);
				text += content.content.length;
				return { type: d.ComponentType.TextDisplay, ...content };
			}
			const label = plainField("label", item.label);
			const description = plainField("description", item.description);
			check("label", label.label.length, MODAL_LIMITS.label);
			check(
				"description",
				description.description?.length ?? 0,
				MODAL_LIMITS.description,
			);
			checkCustomId(item.key);
			if (keys.has(item.key))
				throw new Error(`modal key used twice: ${item.key}`);
			keys.add(item.key);
			return {
				type: d.ComponentType.Label,
				...label,
				...description,
				component: wireInput(item.input, item.key),
			};
		},
	);
	check("text", text, MODAL_LIMITS.text);
	return { custom_id: checkCustomId(m.customId), ...title, components };
}
