import { opt } from "./opt";
import type { SlashCommandRoute } from "../SlashCommandManager";

export const quickrank: SlashCommandRoute = {
	description: "Quickrank config",
	subcommands: {
		list: { route: "quickrank list" },
		add: {
			description: "add quickrank",
			subcommands: {
				named: {
					route: "quickrank add named",
					args: {
						name: opt.string("The name for /rank"),
						role: opt.role("Role to give"),
					},
					// TODO arg parser needs to be updated to do options better for slash commands
				},
				reaction: {
					route: "quickrank add reaction",
					args: {
						reaction: opt.string("An emoji from your server"),
						role: opt.role("Role to give"),
					},
				},
				provides: {
					route: "quickrank add provides",
					args: {
						role1: opt.role("Role"),
						role2: opt.role(
							"Role to give automatically when role1 is given",
						),
					},
				},
				// should provides happen on role change events too?
			},
		},
		remove: {
			route: "quickrank remove role",
			args: { role: opt.role("Role to remove from quickrank") },
		},
		set: {
			description: "set quickrank",
			subcommands: {
				role: {
					route: "quickrank set role",
					args: {
						role: opt.role(
							"Role of people who can bypass quickrank",
						),
					},
				},
			},
		},
	},
};
