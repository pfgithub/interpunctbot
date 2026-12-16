// The ticket panel's forms (panel.ts): the welcome message, the question members answer
// before their ticket opens, and posting the button.

import { ChannelType } from "discord-api-types/v10";
import {
	boxValue,
	designHint,
	labelled,
	modal,
	modalText,
	storedDesign,
	textInput,
	MAX_MODAL_TEXT,
	type Catalog,
	type Design,
} from "../../framework";
import type { Msg } from "./panel";
import type { TicketConfig } from "./storage";
import { plainOf } from "../../framework";

/** The bot's parts a welcome message's design can place. */
export const WELCOME_BLOCKS = ["ticket", "rank"] as const;

export function welcomeForm(t: Catalog, config: TicketConfig) {
	const form = t.tickets.forms.welcome;
	const design = storedDesign(config.welcomeDesign);
	return modal<Msg>({
		title: form.title,
		keepDraft: false,
		items: [
			labelled({
				label: form.label,
				description: form.description,
				key: "welcome",
				input: textInput({
					style: "paragraph",
					required: false,
					maxLength: MAX_MODAL_TEXT,
					placeholder: form.placeholder,
					...(config.welcome
						? { value: boxValue(config.welcome, design) }
						: {}),
				}),
			}),
			modalText(
				designHint(
					t,
					plainOf(config.welcome || form.placeholder),
					design,
					WELCOME_BLOCKS,
				),
			),
		],
		on: { t: "welcome" },
	});
}

export function questionForm(t: Catalog, config: TicketConfig) {
	const form = t.tickets.forms.question;
	return modal<Msg>({
		title: form.title,
		keepDraft: false,
		items: [
			labelled({
				label: form.label,
				description: form.description,
				key: "question",
				input: textInput({
					required: false,
					maxLength: 45,
					placeholder: form.placeholder,
					...(config.question ? { value: config.question } : {}),
				}),
			}),
		],
		on: { t: "question" },
	});
}

/** The posted Open a ticket message, for its form: its text or design, and the button's label. */
export type Posted = { text: string; design?: Design; label?: string };

export function postForm(
	t: Catalog,
	config: TicketConfig,
	posted: Posted | undefined,
) {
	const form = t.tickets.forms.post;
	const text = posted?.text || form.text;
	return modal<Msg>({
		title: config.button ? form.change : form.post,
		keepDraft: false,
		items: [
			labelled({
				label: form.channel,
				description: config.button
					? form.channelMoves
					: form.channelNew,
				key: "channel",
				input: {
					type: "channelSelect",
					channelTypes: [
						ChannelType.GuildText,
						ChannelType.GuildAnnouncement,
					],
					...(config.button
						? { defaults: [config.button.channel] }
						: {}),
				},
			}),
			labelled({
				label: form.message,
				description: form.messageDescription,
				key: "text",
				input: textInput({
					style: "paragraph",
					maxLength: MAX_MODAL_TEXT,
					value: boxValue(plainOf(text), posted?.design),
				}),
			}),
			modalText(designHint(t, plainOf(text), posted?.design, ["open"])),
			labelled({
				label: form.button,
				key: "label",
				input: textInput({
					maxLength: 80,
					value: plainOf(posted?.label ?? form.label),
				}),
			}),
		],
		on: { t: "post" },
	});
}
