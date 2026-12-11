import * as nr from "../NewRouter";
import client from "../../bot";
import { permTheyCanManageRole, permWeCanManageRole } from "../Info";
import { Routes } from "discord-api-types/v10";
import { SampleMessage, button, componentRow } from "../lib/buttons";

// TODO what instead of removing the role, it returns a hidden where you can toggle the role?
nr.ginteractionhandler["GRANTROLE"] = {
	async handle(info, custom_id) {
		const [, role_id] = custom_id.split("|");
		let adding_role = true;
		try {
			if (info.member!.roles.cache.has(role_id)) {
				adding_role = false;
				await info.member!.roles.remove(role_id);
			} else {
				await info.member!.roles.add(role_id);
			}
		} catch (e) {
			console.log(e);
			if (info.raw_interaction) {
				await info.raw_interaction.replyHiddenHideCommand(
					"<:failure:508841130503438356> There was an error " +
						(adding_role ? "giving you" : "removing") +
						" the role <@&" +
						role_id +
						">",
				);
				return;
			}
		}
		if (info.raw_interaction) {
			await info.raw_interaction.replyHiddenHideCommand(
				(adding_role
					? "<:success:508840840416854026> Given"
					: "<:info:508842207089000468> Removed") +
					" role <@&" +
					role_id +
					">. Press the button again to undo.",
			);
		}
		return;
	},
};

nr.globalCommand(
	"/help/buttons/grantrolebtn",
	"grantrolebtn",
	{
		usage: "grantrolebtn {Required|ButtonText} {Required|role}",
		description: "Create a button that, when clicked, gives people a role.",
		extendedDescription: "Edit the text with {Command|editmsg}.",
		examples: [
			{
				in: "{ExampleUserMessageNoPfx|/button role name: Become Bad role: @bad}",
				out: "{Screenshot|https://i.imgur.com/y56NMZH.png}",
			},
		],
		perms: { runner: ["manage_bot"] },
	},
	nr.list(nr.a.backtick(), ...nr.a.role()),
	async ([word, role], info) => {
		if (!(await permTheyCanManageRole(role, info))) return;
		if (!(await permWeCanManageRole(role, info))) return;

		const data: SampleMessage = {
			content: "​",
			embeds: [],
			components: [
				componentRow([
					button("GRANTROLE|" + role.id, word, "primary", {}),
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
