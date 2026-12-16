// Style samples of what a button press can answer with: a private reply ("Only you can
// see this"), "thinking…" that resolves after 3 seconds (public and private), an update
// in place, a slow update (the button's loading state), a follow-up, and modals with
// every input Discord has. A persistent element, so its buttons keep working after a
// restart.

import {
	button,
	checkbox,
	checkboxGroup,
	defer,
	element,
	fileUpload,
	labelled,
	markup,
	modal,
	modalText,
	noAnswer,
	radioGroup,
	raw,
	reply,
	selectInput,
	slashMention,
	textInput,
	type Ctx,
	type Field,
	type ModalItem,
	type Text,
	type InServer,
} from "../../framework";
import { number, object, type Infer } from "../../../db/stored-json";
import { samplesRequire, sampleLabel, type Topic } from "./topic";
import { sleep } from "../../../lib/sleep";
import { plural } from "../../../lib/text";

type Form = "text" | "pickers" | "choices";
const FORMS: Form[] = ["text", "pickers", "choices"];

/** As stored (the elements table): how many times each kind of press counted. */
const STATE = object({ updates: number, followUps: number, forms: number });
type State = Infer<typeof STATE>;
/** The presses that carry nothing but what they are. */
const PLAIN = [
	"private",
	"think",
	"thinkPrivately",
	"update",
	"slow",
	"followUp",
] as const;
type Msg =
	| { t: (typeof PLAIN)[number] }
	| { t: "open"; form: Form }
	| { t: "submit"; form: Form };

const TAGS = {
	private: "p",
	think: "t",
	thinkPrivately: "q",
	update: "u",
	slow: "w",
	followUp: "f",
	open: "o",
	submit: "m",
} as const;

/** How long the thinking presses think before they answer. */
const THINK_MS = 3000;
const THINK_SECONDS = THINK_MS / 1000;

const options = (...labels: string[]) =>
	labels.map((l) => ({ label: l, value: l.toLowerCase() }));

/** Each form has at most five items (Discord's limit), so the inputs are in three. */
const FORM_ITEMS: { [f in Form]: { title: string; items: ModalItem[] } } = {
	text: {
		title: "Text inputs and a select menu",
		items: [
			modalText(
				raw(
					"A **text display** in a modal: it can have markdown.\n-# And subtext.",
				),
			),
			labelled({
				label: "Short text",
				description: "A label's description, under the label",
				key: "short",
				input: textInput({
					placeholder: "A placeholder",
					maxLength: 50,
				}),
			}),
			labelled({
				label: "Paragraph",
				key: "paragraph",
				input: textInput({
					style: "paragraph",
					value: "A value filled in when the form opens.",
					required: false,
				}),
			}),
			labelled({
				label: "String select",
				key: "fruit",
				input: selectInput({
					type: "select",
					placeholder: "Choose a fruit",
					options: [
						{ label: "Apple", value: "apple", emoji: "🍎" },
						{ label: "Banana", value: "banana", emoji: "🍌" },
					],
				}),
			}),
			labelled({
				label: "Checkbox",
				description: "One box: on or off",
				key: "agree",
				input: checkbox(),
			}),
		],
	},
	pickers: {
		title: "Member, role, channel and file pickers",
		items: [
			labelled({
				label: "Member select",
				key: "member",
				input: selectInput({ type: "userSelect", required: false }),
			}),
			labelled({
				label: "Role select",
				key: "role",
				input: selectInput({
					type: "roleSelect",
					max: 3,
					required: false,
				}),
			}),
			labelled({
				label: "Channel select",
				key: "channel",
				input: selectInput({ type: "channelSelect", required: false }),
			}),
			labelled({
				label: "Mentionable select",
				key: "mentionable",
				input: selectInput({
					type: "mentionableSelect",
					required: false,
				}),
			}),
			labelled({
				label: "File upload",
				description: "Up to 2 images",
				key: "files",
				input: fileUpload({
					min: 0,
					max: 2,
					required: false,
					fileTypes: ["image"],
				}),
			}),
		],
	},
	choices: {
		title: "Radio group, checkbox group, checkbox",
		items: [
			modalText(
				"Choices: one of a radio group, any of a checkbox group.",
			),
			labelled({
				label: "Radio group",
				key: "size",
				input: radioGroup({
					options: [
						{ label: "Small", value: "small" },
						{
							label: "Medium",
							value: "medium",
							description: "An option's description",
							default: true,
						},
						{ label: "Large", value: "large" },
					],
				}),
			}),
			labelled({
				label: "Checkbox group",
				key: "toppings",
				input: checkboxGroup({
					min: 0,
					max: 3,
					required: false,
					options: options("Cheese", "Tomato", "Olives", "Basil"),
				}),
			}),
			labelled({
				label: "Checkbox",
				key: "remember",
				input: checkbox({ default: true }),
			}),
		],
	},
};

/** A submitted field, for the private answer. */
function shown(ctx: Ctx, key: string, f: Field): Text {
	switch (f.kind) {
		case "text":
			return markup`${key}: ${f.value || "(empty)"}`;
		case "select":
		case "checkboxes":
			return markup`${key}: ${f.values.join(", ") || "(none)"}`;
		case "files":
			return markup`${key}: ${
				ctx
					.input!.files(key)
					.map((a) => a.filename)
					.join(", ") || "(none)"
			}`;
		case "radio":
			return markup`${key}: ${f.value ?? "(none)"}`;
		case "checkbox":
			return markup`${key}: ${f.value ? "checked" : "not checked"}`;
	}
}

function submitted(ctx: Ctx): Text {
	const lines = [...(ctx.input?.fields ?? new Map<string, Field>())].map(
		([key, f]) => markup`- ${shown(ctx, key, f)}`,
	);
	return lines.reduce(
		(all, l) => markup`${all}\n${l}`,
		raw("You sent this form. Only you can see this answer:"),
	);
}

const after = (ms: number, text: string, visibility: "public" | "private") =>
	defer(visibility, async () => {
		await sleep(ms);
		return reply(text, { visibility });
	});

export const interactionsPanel = element<State, Msg, InServer>({
	kind: "STYLESPANEL",
	state: STATE,
	requires: samplesRequire,
	encode(msg) {
		return "form" in msg ? [TAGS[msg.t], msg.form] : [TAGS[msg.t]];
	},
	decode([tag, form]) {
		const plain = PLAIN.find((t) => TAGS[t] === tag);
		if (plain) return { t: plain };
		const f = FORMS.find((x) => x === form);
		if (!f) return undefined;
		if (tag === TAGS.open) return { t: "open", form: f };
		if (tag === TAGS.submit) return { t: "submit", form: f };
		return undefined;
	},
	render: (state) => ({
		text: markup`${sampleLabel("interactions", 1, "press the buttons: each answers as a button can")}
**What a button press can answer**
Updated in place ${String(state.updates)} ${plural(state.updates, "time")} · follow-ups: ${String(state.followUps)} · forms sent: ${String(state.forms)}
-# The message menu: right-click this message (or tap and hold it), then Apps → interpunct.`,
		rows: [
			[
				button({ label: "Reply privately", on: { t: "private" } }),
				button({ label: "Think, then reply", on: { t: "think" } }),
				button({
					label: "Think privately",
					on: { t: "thinkPrivately" },
				}),
			],
			[
				button({
					label: "Update this message",
					style: "primary",
					on: { t: "update" },
				}),
				button({ label: "Update slowly", on: { t: "slow" } }),
				button({ label: "Follow up", on: { t: "followUp" } }),
			],
			[
				button({
					label: "Form: text",
					on: { t: "open", form: "text" },
				}),
				button({
					label: "Form: pickers",
					on: { t: "open", form: "pickers" },
				}),
				button({
					label: "Form: choices",
					on: { t: "open", form: "choices" },
				}),
			],
		],
	}),
	async update(state, msg, ctx) {
		switch (msg.t) {
			case "private":
				return {
					response: reply(
						markup`A private reply. Discord shows it only to you, with a link to dismiss it. The next step would be a command: ${slashMention("help")}.`,
						{ visibility: "private" },
					),
				};
			case "think":
				return {
					response: after(
						THINK_MS,
						`This answer came after ${THINK_SECONDS} seconds of thinking.`,
						"public",
					),
				};
			case "thinkPrivately":
				return {
					response: after(
						THINK_MS,
						`This private answer came after ${THINK_SECONDS} seconds of thinking.`,
						"private",
					),
				};
			case "update":
				return { state: { ...state, updates: state.updates + 1 } };
			case "slow":
				// longer than the 2 s after which the framework acknowledges the press
				await sleep(THINK_MS);
				return { state: { ...state, updates: state.updates + 1 } };
			case "followUp":
				return {
					state: { ...state, followUps: state.followUps + 1 },
					response: reply(
						"A follow-up: a new message after the update of the message above.",
					),
				};
			case "open": {
				const form = FORM_ITEMS[msg.form];
				return {
					modal: modal<Msg>({
						title: form.title,
						items: form.items,
						on: { t: "submit", form: msg.form },
					}),
				};
			}
			case "submit":
				return {
					state: { ...state, forms: state.forms + 1 },
					response: reply(submitted(ctx), { visibility: "private" }),
				};
		}
	},
});

export const interactionsTopic: Topic = {
	summary:
		"a message whose buttons answer privately, think for 3 seconds, update the message, follow up and open forms with every input",
	async post(ctx) {
		await interactionsPanel.post(ctx, {
			updates: 0,
			followUps: 0,
			forms: 0,
		});
		return noAnswer;
	},
};
