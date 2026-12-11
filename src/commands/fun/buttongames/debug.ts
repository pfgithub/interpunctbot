import * as nr from "../../../NewRouter";
import client from "../../../../bot";
import { Routes } from "discord-api-types/v10";
import { SampleMessage, button, componentRow } from "../../../lib/buttons";

nr.globalCommand(
	"/help/test/spooky",
	"spooky",
	{
		usage: "spooky",
		description: "spooky",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const v: SampleMessage = {
			content: "spooky",
			embeds: [],
			components: [
				componentRow([button("boo_btn", "Boo!", "primary", {})]),
			],
			allowed_mentions: { parse: [] },
		};
		await client.rest.post(
			Routes.channelMessages(info.message.channel.id),
			{
				body: v,
			},
		);
	},
);

nr.ginteractionhandler["boo_btn"] = {
	async handle(info, custom_id) {
		if (info.raw_interaction) {
			await info.raw_interaction.replyHiddenHideCommand("👻", [
				componentRow([
					{
						type: 3,
						custom_id: "dropdown",
						options: [
							{ label: "Hi!", value: "one" },
							{ label: "Bye", description: "desc", value: "two" },
							{
								label: "Hmm",
								description: "woah",
								value: "three",
							},
						],
						placeholder: "default",
						min_values: 1,
						max_values: 3,
					},
				]),
			]);
		}
	},
};

// placeholder buttons (panel buttons with no action, the help2 menu): acknowledge the click
// without changing anything, so the client doesn't show "interaction failed"
nr.ginteractionhandler["NONE"] = {
	async handle(info) {
		await info.raw_interaction!.sendRaw({ type: 6 });
	},
};

nr.ginteractionhandler["TESTSAFEMODE"] = {
	async handle(info, custom_id_split) {
		const [, idbit] = custom_id_split.split("|");
		await info.raw_interaction!.sendRaw({
			type: 7,
			data: {
				content: "fancy! a message! neat! " + Date.now(),
				allowed_mentions: { parse: [] },
				components: [
					componentRow([
						button(
							"TESTSAFEMODE|error",
							"× error :/",
							"deny",
							idbit === "error"
								? {
										emoji: {
											name: "dnjklancjkd",
											id: "cdjnklanl",
											animated: false,
										},
									}
								: {},
						),
						button(
							"TESTSAFEMODE|success",
							"✓ succeed :)",
							"accept",
							{},
						),
					]),
				],
			},
		});
	},
};

nr.globalCommand(
	"/help/test/help2",
	"help2",
	{
		usage: "help2",
		description: "help2",
		examples: [],
		perms: { fun: true },
	},
	nr.list(),
	async ([], info) => {
		const data: SampleMessage = {
			content: "help2",
			embeds: [],
			components: [
				componentRow([
					button("NONE", "Configuration", "secondary", {}),
					button("NONE", "Games", "secondary", {}),
					button("NONE", "Tickets", "secondary", {}),
					button("NONE", "Emoji", "secondary", {}),
					button("NONE", "Messages", "secondary", {}),
				]),
				componentRow([
					button("NONE", "Channels", "secondary", {}),
					button("NONE", "Administration", "secondary", {}),
					button("NONE", "Custom Commands", "secondary", {}),
					button("NONE", "Log", "secondary", {}),
					button("NONE", "Fun", "secondary", {}),
				]),
				componentRow([
					button("NONE", "speedrun.com", "secondary", {}),
					button("NONE", "Quickrank", "secondary", {}),
					button("NONE", "Autodelete", "secondary", {}),
				]),
				componentRow([
					{
						type: 2,
						style: 5,
						label: "Full Help",
						url: "https://interpunct.info/help",
						disabled: false,
					},
				]),
			],
			allowed_mentions: { parse: [] },
		};
		await client.rest.post(
			Routes.channelMessages(info.message.channel.id),
			{
				body: data,
			},
		);
	},
);
