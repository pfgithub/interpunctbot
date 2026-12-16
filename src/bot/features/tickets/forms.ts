// The ticket panel's forms (panel.ts): the welcome message, the question members answer
// before their ticket opens, and posting the button.

import { ChannelType } from "discord-api-types/v10";
import {
	boxValue,
	designHint,
	labelled,
	modal,
	modalText,
	raw,
	storedDesign,
	textInput,
	MAX_MODAL_TEXT,
} from "../../framework";
import type { Msg } from "./panel";
import type { TicketConfig } from "./storage";

/** The bot's parts a welcome message's design can place. */
export const WELCOME_BLOCKS = ["ticket", "rank"] as const;

export function welcomeForm(config: TicketConfig) {
	const design = storedDesign(config.welcomeDesign);
	return modal<Msg>({
		title: "Welcome message",
		keepDraft: false,
		items: [
			labelled({
				label: "Welcome message",
				description:
					"Starts every ticket. {Name} is the member's name, {Mention} their mention. Or a design code.",
				key: "welcome",
				input: textInput({
					style: "paragraph",
					required: false,
					maxLength: MAX_MODAL_TEXT,
					placeholder:
						"Thanks for reaching out! Staff will be with you soon.",
					...(config.welcome
						? { value: boxValue(config.welcome, design) }
						: {}),
				}),
			}),
			modalText(
				raw(
					designHint(
						config.welcome ||
							"Thanks for reaching out! Staff will be with you soon.",
						design,
						WELCOME_BLOCKS,
					),
				),
			),
		],
		on: { t: "welcome" },
	});
}

export function questionForm(config: TicketConfig) {
	return modal<Msg>({
		title: "Question before it opens",
		keepDraft: false,
		items: [
			labelled({
				label: "Question",
				description:
					"Members answer it in a form; the answer starts their ticket. Empty: no question.",
				key: "question",
				input: textInput({
					required: false,
					maxLength: 45,
					placeholder: "What do you need help with?",
					...(config.question ? { value: config.question } : {}),
				}),
			}),
		],
		on: { t: "question" },
	});
}

const POST_TEXT =
	"**Need help?** Open a ticket: a private channel with the staff.";

export function postForm(config: TicketConfig) {
	return modal<Msg>({
		title: "Post the button",
		keepDraft: false,
		items: [
			labelled({
				label: "Channel",
				description: "Where members ask for help.",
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
				label: "Message",
				description: "Text, or a design code from the website.",
				key: "text",
				input: textInput({
					style: "paragraph",
					maxLength: MAX_MODAL_TEXT,
					value: POST_TEXT,
				}),
			}),
			modalText(raw(designHint(POST_TEXT, undefined, ["open"]))),
			labelled({
				label: "Button",
				key: "label",
				input: textInput({ maxLength: 80, value: "Open a ticket" }),
			}),
		],
		on: { t: "post" },
	});
}
