import * as nr from "../NewRouter";
import client from "../../bot";
import { Routes } from "discord-api-types/v10";
import { SampleMessage, button, componentRow } from "../lib/buttons";

nr.globalCommand(
	"/help/test/createticketbtn",
	"createticketbtn",
	{
		usage: "createticketbtn",
		description: "createticketbtn `Ticket message`",
		examples: [],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(nr.a.backtick()),
	async ([word], info) => {
		const data: SampleMessage = {
			content: "​",
			embeds: [],
			components: [
				componentRow([button("CREATETICKET", word, "primary", {})]),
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
