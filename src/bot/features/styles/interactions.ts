// Style samples of what a button press can answer with: a private reply ("Only you can
// see this"), "thinking…" that resolves after 3 seconds (public and private), an update
// in place, a slow update (the button's loading state), a follow-up, and modals with
// every input Discord has. A persistent element, so its buttons keep working after a
// restart.

import {
	button,
	checkbox,
	checkboxGroup,
	colorPicker,
	defer,
	element,
	fileUpload,
	joinText,
	labelled,
	modal,
	modalText,
	noAnswer,
	radioGroup,
	reply,
	selectInput,
	slashMention,
	textInput,
	type Catalog,
	type Ctx,
	type Field,
	type ModalItem,
	type Plain,
	type Text,
	type InServer,
} from "../../framework";
import { number, object, type Infer } from "../../../db/stored-json";
import { samplesRequire, sampleLabel, type Topic } from "./topic";
import { sleep } from "../../../lib/sleep";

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

/** The checkbox group's toppings, by their values. */
const TOPPINGS = ["cheese", "tomato", "olives", "basil"] as const;

/** Each form has at most five items (Discord's limit), so the inputs are in three. */
function formItems(
	t: Catalog,
	form: Form,
): { title: Plain; items: ModalItem[] } {
	const i = t.styles.interactions;
	switch (form) {
		case "text":
			return {
				title: i.text.title,
				items: [
					modalText(i.text.display),
					labelled({
						label: i.text.short,
						description: i.text.shortDescription,
						key: "short",
						input: textInput({
							placeholder: i.text.placeholder,
							maxLength: 50,
						}),
					}),
					labelled({
						label: i.text.paragraph,
						key: "paragraph",
						input: textInput({
							style: "paragraph",
							value: i.text.paragraphValue,
							required: false,
						}),
					}),
					labelled({
						label: i.text.stringSelect,
						key: "fruit",
						input: selectInput({
							type: "select",
							placeholder: i.text.chooseFruit,
							options: [
								{
									label: i.text.apple,
									value: "apple",
									emoji: "🍎",
								},
								{
									label: i.text.banana,
									value: "banana",
									emoji: "🍌",
								},
							],
						}),
					}),
					labelled({
						label: i.text.checkbox,
						description: i.text.checkboxDescription,
						key: "agree",
						input: checkbox(),
					}),
				],
			};
		case "pickers":
			return {
				title: i.pickers.title,
				items: [
					labelled({
						label: i.pickers.member,
						key: "member",
						input: selectInput({
							type: "userSelect",
							required: false,
						}),
					}),
					labelled({
						label: i.pickers.role,
						key: "role",
						input: selectInput({
							type: "roleSelect",
							max: 3,
							required: false,
						}),
					}),
					labelled({
						label: i.pickers.channel,
						key: "channel",
						input: selectInput({
							type: "channelSelect",
							required: false,
						}),
					}),
					labelled({
						label: i.pickers.mentionable,
						key: "mentionable",
						input: selectInput({
							type: "mentionableSelect",
							required: false,
						}),
					}),
					labelled({
						label: i.pickers.files,
						description: i.pickers.filesDescription,
						key: "files",
						input: fileUpload({
							min: 0,
							max: 2,
							required: false,
							fileTypes: ["image"],
						}),
					}),
				],
			};
		case "choices":
			return choicesForm(i);
	}
}

/** The choices form: a radio group, checkboxes, a checkbox and a color picker. */
function choicesForm(i: Catalog["styles"]["interactions"]): {
	title: Plain;
	items: ModalItem[];
} {
	return {
		title: i.choices.title,
		items: [
			modalText(i.choices.intro),
			labelled({
				label: i.choices.radio,
				key: "size",
				input: radioGroup({
					options: [
						{ label: i.choices.small, value: "small" },
						{
							label: i.choices.medium,
							value: "medium",
							description: i.choices.mediumDescription,
							default: true,
						},
						{ label: i.choices.large, value: "large" },
					],
				}),
			}),
			labelled({
				label: i.choices.checkboxGroup,
				key: "toppings",
				input: checkboxGroup({
					min: 0,
					max: 3,
					required: false,
					options: TOPPINGS.map((v) => ({
						label: i.choices.toppings[v],
						value: v,
					})),
				}),
			}),
			labelled({
				label: i.choices.checkbox,
				key: "remember",
				input: checkbox({ default: true }),
			}),
			labelled({
				label: i.choices.color,
				description: i.choices.colorDescription,
				key: "color",
				input: colorPicker({
					default: 0x5865f2,
					required: false,
				}),
			}),
		],
	};
}

/** A submitted field, for the private answer. */
function shown(ctx: Ctx, key: string, f: Field): Text {
	const i = ctx.t.styles.interactions;
	switch (f.kind) {
		case "text":
			return i.field(key, f.value || i.empty);
		case "select":
		case "checkboxes":
			return i.field(key, f.values.length ? i.values(f.values) : i.none);
		case "files": {
			const names = ctx.input!.files(key).map((a) => a.filename);
			return i.field(key, names.length ? i.values(names) : i.none);
		}
		case "radio":
			return i.field(key, f.value ?? i.none);
		case "checkbox":
			return i.field(key, f.value ? i.checked : i.notChecked);
		case "color":
			return i.field(key, f.value == null ? i.none : i.color(f.value));
	}
}

function submitted(ctx: Ctx): Text {
	const lines = [...(ctx.input?.fields ?? new Map<string, Field>())].map(
		([key, f]) => shown(ctx, key, f),
	);
	return joinText([ctx.t.styles.interactions.sent, ...lines], "\n");
}

const after = (ms: number, text: Plain, visibility: "public" | "private") =>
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
	render: (state, ctx) => {
		const t = ctx.guildT;
		const i = t.styles.interactions;
		return {
			text: i.panel(sampleLabel(t, "interactions", 1, i.label), state),
			rows: [
				[
					button({ label: i.replyPrivately, on: { t: "private" } }),
					button({ label: i.think, on: { t: "think" } }),
					button({
						label: i.thinkPrivately,
						on: { t: "thinkPrivately" },
					}),
				],
				[
					button({
						label: i.update,
						style: "primary",
						on: { t: "update" },
					}),
					button({ label: i.updateSlowly, on: { t: "slow" } }),
					button({ label: i.followUp, on: { t: "followUp" } }),
				],
				[
					button({
						label: i.formText,
						on: { t: "open", form: "text" },
					}),
					button({
						label: i.formPickers,
						on: { t: "open", form: "pickers" },
					}),
					button({
						label: i.formChoices,
						on: { t: "open", form: "choices" },
					}),
				],
			],
		};
	},
	async update(state, msg, ctx) {
		const i = ctx.t.styles.interactions;
		switch (msg.t) {
			case "private":
				return {
					response: reply(i.privateReply(slashMention("help")), {
						visibility: "private",
					}),
				};
			case "think":
				return {
					response: after(
						THINK_MS,
						i.thought(THINK_SECONDS),
						"public",
					),
				};
			case "thinkPrivately":
				return {
					response: after(
						THINK_MS,
						i.thoughtPrivately(THINK_SECONDS),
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
					response: reply(i.followUpReply),
				};
			case "open": {
				const form = formItems(ctx.t, msg.form);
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
	summary: (t) => t.styles.interactions.summary,
	// the panel has its own label
	samples: (t) => [
		{
			what: t.styles.interactions.label,
			async post(ctx) {
				await interactionsPanel.post(ctx, {
					updates: 0,
					followUps: 0,
					forms: 0,
				});
				return noAnswer;
			},
		},
	],
};
