// `ticket invitation`: the message members react to to open a ticket (hooks.ts).

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { arg, command, fail, raw, reply, renderDocs } from "../../framework";
import { withSuggestions } from "./commands";
import { botPermissionsIn, guildOf } from "./dg";
import { ticketConfig, updateTicketConfig } from "./storage";

export const invitationCommand = command({
	name: "ticket invitation",
	slash: false,
	docs: {
		usage: "ticket invitation {Required|message link}",
		description: "Set the message that members react to to open a ticket.",
		extendedDescription:
			'Any reaction on the invitation message opens a ticket for the member who reacted, and {Interpunct} removes their reaction. If nobody has reacted yet, {Interpunct} copies the first reaction so members have one to click (and opens a ticket for whoever added it). For a button instead of a reaction, use {Command|createticketbtn}.\n\n{Interpunct} needs:\n- Read Message History, Add Reactions and Manage Messages in the invitation\'s channel\n- Manage Channels in the ticket category\n\n{Heading|Common problems}\n- "I could not find the message you linked…" → Give {Interpunct} View Channel and Read Message History in that channel.\n- "In order for me to remove reactions…" → Give {Interpunct} Manage Messages in that channel.\n- "In order for me to add reactions…" → Give {Interpunct} Add Reactions in that channel.\n- "In order for me to be able to open and close tickets…" → In {Interpunct}\'s overwrite on the ticket category, turn on Manage Channels.\n- "The message you linked is on a different server…" → Link a message from this server.',
		examples: [
			{
				in: "ticket invitation https://discord.com/channels/…",
				out: "{Emoji|success} The ticket invitation message is set!\nReact to the invitation message to pick the reaction. (then the next setup step)",
			},
			{
				in: "ticket invitation not a link",
				out: "{Emoji|failure} Right click/tap and hold the message you want to use as an invitation message and select Copy Message Link. Then use it {Command|ticket invitation PASTE}",
			},
		],
	},
	args: {
		message_link: arg.words({
			description:
				"The invitation message's link (right click it and select Copy Message Link)",
		}),
	},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx, { message_link: link }) {
		const guildId = guildOf(ctx).id;
		const ids = link.match(/[0-9]{5,}/g);
		if (!ids || ids.length !== 3)
			return fail(
				raw(
					await renderDocs(
						ctx,
						"Right click/tap and hold the message you want to use as an invitation message and select Copy Message Link. Then use it {Command|ticket invitation PASTE}",
					),
				),
			);
		const [linkGuild, channelId, messageId] = ids as [
			string,
			string,
			string,
		];
		if (linkGuild !== guildId)
			return fail(
				raw(
					await renderDocs(
						ctx,
						"The message you linked is on a different server. Please select a message from this server to be the ticket invitation.",
					),
				),
			);
		if (ctx.guilds.channel(channelId)?.guildId !== guildId)
			return fail(
				raw(
					"I could not find the channel <#" +
						channelId +
						">. Maybe I don't have permission to view it?",
				),
			);
		const invitation = await ctx.discord
			.fetchMessage(channelId, messageId)
			.catch(() => undefined);
		if (!invitation)
			return fail(
				raw(
					"I could not find the message you linked in <#" +
						channelId +
						">. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.",
				),
			);

		// the bot removes members' reactions and adds the first one
		const there = botPermissionsIn(ctx, channelId);
		if (there !== undefined && !(there & P.ManageMessages))
			return fail(
				raw(
					"In order for me to remove reactions, I need permission to Manage Messages in <#" +
						channelId +
						">.",
				),
			);
		if (there !== undefined && !(there & P.AddReactions))
			return fail(
				raw(
					"In order for me to add reactions, I need permission to Add Reactions in <#" +
						channelId +
						">.",
				),
			);
		// tickets open and close in the category (`ticket category` checks it there too)
		const { category } = (await ticketConfig(guildId)).main;
		const inCategory =
			category === undefined
				? undefined
				: botPermissionsIn(ctx, category);
		if (inCategory !== undefined && !(inCategory & P.ManageChannels))
			return fail(
				raw(
					`In order for me to be able to open and close tickets, I need permission to Manage Channels in <#${category}>.`,
				),
			);
		const config = await updateTicketConfig(guildId, (main) => {
			main.invitation = { channel: channelId, message: invitation.id };
		});
		return reply(
			raw(
				await withSuggestions(
					ctx,
					"The ticket invitation message is set!" +
						((invitation.reactions ?? []).length === 0
							? "\nReact to the invitation message to pick the reaction."
							: ""),
					config,
				),
			),
			{ tone: "success" },
		);
	},
});
