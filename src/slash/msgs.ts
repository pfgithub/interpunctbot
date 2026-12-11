import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const msgs: SlashCommandRoute = {
	description: "Configure messages",
	subcommands: {
		user_join: {
			description: "Set/remove join message",
			subcommands: {
				set: {
					route: "messages set welcome",
					args: {
						channel: opt.channel(
							"Channel to send join messages in",
						),
						message: opt.multiline(
							"Join message. Mention or Name in curly brackets is replaced by the joiner.",
						),
					},
				},
				off: { route: "messages remove welcome" },
			},
		},
		user_leave: {
			description: "Set/remove leave message",
			subcommands: {
				set: {
					route: "messages set goodbye",
					args: {
						channel: opt.channel(
							"Channel to send leave messages in",
						),
						message: opt.multiline(
							"Leave message. Mention or Name in curly brackets is replaced by the leaver.",
						),
					},
				},
				off: { route: "messages remove goodbye" },
			},
		},
		pinbottom: {
			args: {
				channel: opt.channel("Channel to pin the message in"),
				message: opt.optional(opt.multiline("Message to pin")),
			},
		},
		// the message tools; they answer with a modal (send, edit) or privately (source)
		send: {
			route: "sendmsg",
			description:
				"Write a message in an editor; I send it in this channel",
		},
		edit: {
			route: "editmsg",
			description: "Edit one of my messages in an editor",
			args: {
				message_link: opt.string(
					"Link to one of my messages (Copy Message Link)",
				),
			},
		},
		source: {
			route: "viewmsgsource",
			description:
				"Get a message's source markdown, as a file only you see",
			args: {
				message_link: opt.string(
					"Link to the message (Copy Message Link)",
				),
			},
		},
	},
};
