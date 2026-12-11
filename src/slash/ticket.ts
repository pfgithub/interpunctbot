import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";
import { docsURL, globalDocs } from "../NewRouter";
import { dgToDiscord } from "../parseDiscordDG";

export const ticket: SlashCommandRoute = {
	description: "Configure tickets",
	subcommands: {
		setup: {
			description: "Get help setting up tickets",
			// the setup page, as /help shows it (help is a framework command)
			handler: async (info) => {
				const page = globalDocs["/help/ticket/setup"];
				await info.result(
					(
						dgToDiscord(page.body, info) +
						"\n\n**Full Help**: <" +
						docsURL(page.path) +
						">"
					).replace(/\n\n+/g, "\n\n"),
				);
			},
		},
		category: {
			route: "ticket category",
			args: { category: opt.channel("Category to use tickets in") },
		},
		invitation: {
			route: "ticket invitation",
			args: {
				message_link: opt.string("Link to the invitation message"),
			},
		},
		welcome: {
			route: "ticket welcome",
			args: {
				message: opt.optional(
					opt.string(
						"The message (Mention and Name in curly brackets work). Leave empty to unset.",
					),
				),
			},
		},
		logs_transcripts: {
			route: "ticket transcripts",
			args: {
				log_channel: opt.channel(
					"Channel for immediate transcripts of every message sent in a ticket",
				),
			},
		},
		ping: {
			route: "ticket ping",
			args: {
				who: opt.string(
					"Who to ping after someone says something in their ticket",
				),
			},
		},
		autoclose: {
			route: "ticket autoclose",
			args: {
				time: opt.string(
					"How long until the ticket is auto closed. Eg: 15 min. Use 0s to disable.",
				),
			},
		},
		deletetime: {
			route: "ticket deletetime",
			args: {
				time: opt.string(
					"How long from trash can to gone ticket. Default: 1 min",
				),
			},
		},
		diagnose: { route: "ticket diagnose" },
		creatorcanclose: {
			route: "ticket creatorcanclose",
			args: {
				can: opt.oneOf("Can close?", { yes: "Yes", no: "No" }),
			},
		},
		dmonclose: {
			route: "ticket dmonclose",
			args: {
				dm: opt.oneOf("DM creator on close?", {
					yes: "Yes",
					no: "No",
				}),
			},
		},
		disable: { route: "ticket disable" },
	},
};
