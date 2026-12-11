// The `ticket …` settings commands and /ticket. All need Manage Server or the bot manager
// role, except `ticket logs` (a notice that the old logs are gone). Each confirmation ends
// with the next step of the setup (`suggestions`).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../durationFormat";
import {
	mentionsSetterCanSend,
	unpingedRoles,
	type AllowedMentions,
} from "../../../mentions";
import {
	arg,
	command,
	fail,
	raw,
	replies,
	reply,
	type Ctx,
	type Requires,
	type Response,
} from "../../framework";
import { dg, guildOf } from "./dg";
import { ticketConfig, updateTicketConfig, type TicketConfig } from "./storage";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

/**
 * The next step of the setup, or what to set up next once it's done, as the surface
 * shows it.
 */
async function suggestions(ctx: Ctx, config: TicketConfig): Promise<string[]> {
	const main = config.main;
	if (!main.category)
		return [
			await dg(
				ctx,
				"The next step is to set the category for tickets to be added to with.\n{CmdSummary|ticket category}\nMore info in {LinkDocs|/help/ticket/setup}",
			),
		];
	if (!main.invitation)
		return [
			await dg(
				ctx,
				"The next step is to create an invitation message.\n{CmdSummary|ticket invitation}\nMore info in {LinkDocs|/help/ticket/setup}",
			),
		];
	if (!main.joinmsg)
		return [
			await dg(
				ctx,
				"The next step is to set a join message. {Interpunct} will send it when a new ticket is created.\n{CmdSummary|ticket welcome}\nMore info in {LinkDocs|/help/ticket/setup}",
			),
		];
	return [
		"Ticketing is all set up! For more settings, check the docs: " +
			(await dg(ctx, "{LinkDocs|/help/ticket}")),
		...(main.transcripts
			? []
			: [
					await dg(
						ctx,
						"To keep a record of what is said in tickets, set a transcripts channel.\n{CmdSummary|ticket transcripts}",
					),
				]),
	];
}

/** `text`, then the setup's next steps, each on its own line. */
async function withSuggestions(
	ctx: Ctx,
	text: string,
	config: TicketConfig,
): Promise<string> {
	const next = await suggestions(ctx, config);
	return text + next.map((s) => "\n" + s).join("");
}

const success = (text: string) => reply(raw(text), { tone: "success" });
const warning = (text: string) => reply(raw(text), { tone: "warning" });

/**
 * A stored ticket text and what it may ping: @everyone and @here only if its setter has
 * Mention Everyone (otherwise they're taken out, with a warning), and the roles its setter
 * could ping (a warning names the others). Texts stored before this check keep pinging
 * what they mention (messages.ts).
 */
function vetText(
	ctx: Ctx,
	text: string,
	what: string,
): { text: string; mentions: AllowedMentions | undefined; warnings: string[] } {
	const guildId = guildOf(ctx).id;
	const perms =
		ctx.guilds.guildPermissions(guildId, ctx.user.id, ctx.user.roles) ?? 0n;
	const mentionEveryone = (perms & P.MentionEveryone) !== 0n;
	const warnings: string[] = [];
	if (/@(everyone|here)/.test(text) && !mentionEveryone) {
		warnings.push(
			"To include @everyone or @here in " +
				what +
				", you must have permission to MENTION_EVERYONE.",
		);
		text = text.replace(/@(everyone|here)/g, "$1");
	}
	if (!text) return { text, mentions: undefined, warnings };
	const mentions = mentionsSetterCanSend(text, {
		permissions: { has: () => mentionEveryone },
		guild: {
			roles: {
				cache: { get: (id) => ctx.guilds.role(guildId, id) },
			},
		},
	});
	const unpinged = unpingedRoles(text, mentions);
	if (unpinged.length)
		warnings.push(
			unpinged.map((id) => "<@&" + id + ">").join(", ") +
				(unpinged.length === 1 ? " isn't" : " aren't") +
				" mentionable and you don't have permission to MENTION_EVERYONE, so " +
				(unpinged.length === 1 ? "it" : "they") +
				" won't be pinged.",
		);
	return { text, mentions, warnings };
}

const welcome = command({
	name: "ticket welcome",
	docs: {
		usage: "ticket welcome {Required|Welcome Message...}",
		description:
			"Set the message to be sent to users when they create a ticket. Do {Command|ticket welcome} to unset.",
		examples: [],
	},
	args: {
		message: arg.optional(
			arg.words({
				description:
					"The message (Mention and Name in curly brackets work). Leave empty to unset.",
			}),
		),
	},
	requires: manageBot,
	async run(ctx, { message = "" }) {
		const vetted = vetText(ctx, message, "the ticket welcome message");
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.joinmsg = vetted.text;
			main.joinmsgMentions = vetted.mentions;
		});
		return replies(
			...vetted.warnings.map(warning),
			success(
				await withSuggestions(
					ctx,
					"Success! Ticket welcome message " +
						(vetted.text ? "set." : "removed."),
					config,
				),
			),
		);
	},
});

const ping = command({
	name: "ticket ping",
	docs: {
		usage: "ticket ping {Required|@Who to ping}",
		description:
			"Set a person/role to @ after someone says something in a new ticket. do {Command|ticket ping} to unset.",
		examples: [],
	},
	args: {
		who: arg.words({
			description:
				"Who to ping after someone says something in their ticket",
		}),
	},
	requires: manageBot,
	async run(ctx, { who }) {
		const vetted = vetText(ctx, who, "the ticket ping");
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.ping = vetted.text;
			main.pingMentions = vetted.mentions;
		});
		return replies(
			...vetted.warnings.map(warning),
			success(
				await withSuggestions(
					ctx,
					"Success! Ticket ping " +
						(vetted.text ? "set." : "removed."),
					config,
				),
			),
		);
	},
});

const autoclose = command({
	name: "ticket autoclose",
	docs: {
		usage: "ticket autoclose {Required|Time eg 15min}",
		description:
			"automatically close a ticket if no one has sent anything it after the specified period. do {Command|ticket autoclose 0s} to unset.",
		examples: [],
	},
	args: {
		time: arg.duration({
			description:
				"How long until the ticket is auto closed. Eg: 15 min. Use 0s to disable.",
			autocomplete: false,
		}),
	},
	requires: manageBot,
	async run(ctx, { time }) {
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.autoclose = time || undefined;
		});
		return success(
			await withSuggestions(
				ctx,
				"Success! Ticket" +
					(time
						? "s will be automatically closed if no one has said anything after the time period."
						: " autoclose removed."),
				config,
			),
		);
	},
});

const deletetime = command({
	name: "ticket deletetime",
	docs: {
		usage: "ticket deletetime {Required|Time eg 1min}",
		description:
			"set how long to wait after closing a ticket before deleting the channel. messages sent in this time still show up in transcripts. default is 1 minute.",
		examples: [],
	},
	args: {
		time: arg.duration({
			description:
				"How long from trash can to gone ticket. Default: 1 min",
			autocomplete: false,
		}),
	},
	requires: manageBot,
	async run(ctx, { time }) {
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.deletetime = time || undefined;
		});
		return success(
			await withSuggestions(
				ctx,
				"Success! Ticket" +
					(time
						? "s will deleted in " +
							durationFormat(time) +
							" after closing."
						: " delete time set to default (1min)."),
				config,
			),
		);
	},
});

const yesNo = (description: string) =>
	arg.oneOf({ description, values: { yes: "Yes", no: "No" } });

const creatorCanClose = command({
	name: "ticket creatorcanclose",
	docs: {
		usage: "ticket creatorcanclose {Required|yes or no}",
		description: "set if the creator of the ticket can close it themself. ",
		examples: [],
	},
	args: { can: yesNo("Can close?") },
	requires: manageBot,
	async run(ctx, { can }) {
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.creator_cannot_close = can !== "yes";
		});
		return success(
			await withSuggestions(
				ctx,
				"Success! " +
					(config.main.creator_cannot_close
						? "The author of the ticket can only close it before they've sent any messages."
						: "The author of the ticket can close it themselves"),
				config,
			),
		);
	},
});

const dmOnClose = command({
	name: "ticket dmonclose",
	docs: {
		usage: "ticket dmonclose {Required|yes or no}",
		description:
			"set if the creator of the ticket should be dm'd when the ticket is closed.",
		examples: [],
	},
	args: { dm: yesNo("DM creator on close?") },
	requires: manageBot,
	async run(ctx, { dm }) {
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.dm_on_close = dm === "yes";
		});
		return success(
			await withSuggestions(
				ctx,
				"Success! " +
					(config.main.dm_on_close
						? "The author of the ticket will be DMed when the ticket is closed."
						: "The author of the ticket will not be DMed when the ticket is closed"),
				config,
			),
		);
	},
});

const logs = command({
	name: "ticket logs",
	slash: false,
	docs: {
		usage: "ticket logs",
		description:
			"Discontinued: use {Command|ticket transcripts} to save what is said in tickets.",
		examples: [],
	},
	// whatever was given (the old command took two channels) is ignored
	args: { ignored: arg.optional(arg.words({ description: "ignored" })) },
	async run(ctx) {
		return fail(
			raw(
				await dg(
					ctx,
					"Ticket logs are discontinued: Discord now expires attachment links, so the log viewer couldn't open them. Use {Command|ticket transcripts} instead: it copies every message (and attachment) sent in a ticket into a channel.",
				),
			),
		);
	},
});

const transcripts = command({
	name: "ticket transcripts",
	slash: { name: "ticket logs_transcripts" },
	docs: {
		usage: "ticket transcripts {Channel|ticket-transcripts}",
		description:
			"Log all messages sent in a ticket to {Channel|ticket-transcripts}. Does not log edits.",
		examples: [],
	},
	args: {
		log_channel: arg.channel({
			description:
				"Channel for immediate transcripts of every message sent in a ticket",
		}),
	},
	requires: manageBot,
	async run(ctx, { log_channel: channel }) {
		const perms = ctx.guilds.botPermissionsFor(channel.id);
		if (perms !== undefined && !(perms & P.ViewChannel))
			return fail(
				raw(
					"I need permission to read messages in <#" +
						channel.id +
						">",
				),
			);
		if (perms !== undefined && !(perms & P.SendMessages))
			return fail(
				raw(
					"I need permission to send messages in <#" +
						channel.id +
						">",
				),
			);
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.transcripts = channel.id;
		});
		return success(
			await withSuggestions(
				ctx,
				"Success! Messages people send in tickets will be copied into <#" +
					channel.id +
					">",
				config,
			),
		);
	},
});

const SETUP_SCREENSHOT = "https://i.imgur.com/IgmAku7.png";

const category = command({
	name: "ticket category",
	docs: {
		usage: "ticket category {Required|CATEGORY NAME}",
		description:
			"Active tickets will be put into the category you set. It must be empty and with the right permissions.",
		examples: [],
	},
	args: {
		category: arg.channelByName({
			description: "Category to use tickets in",
			types: [ChannelType.GuildCategory],
		}),
	},
	requires: manageBot,
	async run(ctx, { category: found }) {
		const guildId = guildOf(ctx).id;
		if (!found)
			return fail(
				raw(
					"I could not find a category with that name. Make sure you have made a category and its permissions look like this: " +
						SETUP_SCREENSHOT,
				),
			);
		const at = "<#" + found.id + ">";
		const everyone = ctx.guilds
			.overwrites(found.id)
			?.find((o) => o.id === guildId);
		if (!everyone)
			return fail(
				raw(
					`Make sure your permissions for ${at} are set up like this: ${SETUP_SCREENSHOT}`,
				),
			);
		if (everyone.allow & P.ViewChannel)
			return fail(
				raw(
					`@everyone must not be allowed to Read Text Channels & See Voice Channels in ${at}. Your permissions should look something like this: ${SETUP_SCREENSHOT}`,
				),
			);
		if (everyone.deny & P.SendMessages)
			return fail(
				raw(
					`@everyone needs to be allowed to send messages in ${at}. https://i.imgur.com/UkAp4ZW.png`,
				),
			);
		const perms = ctx.guilds.botPermissionsFor(found.id) ?? 0n;
		if (!(perms & P.ViewChannel))
			return fail(
				raw(
					`I need permission to View Channels in ${at}. Check that my permissions and channel overwrites are correct.`,
				),
			);
		if (!(perms & P.ManageChannels))
			return fail(
				raw(
					`I need permission to MANAGE CHANNELS in ${at}. Check that my permissions and channel overwrites are correct.`,
				),
			);
		const config = await updateTicketConfig(guildId, (main) => {
			main.category = found.id;
		});
		return success(
			await withSuggestions(
				ctx,
				`Success! Tickets will be created in the ${at} channel.`,
				config,
			),
		);
	},
});

const info = command({
	name: "ticket info",
	slash: false,
	docs: {
		usage: "ticket info",
		description: "debug command",
		examples: [],
	},
	args: {},
	requires: manageBot,
	async run(ctx) {
		const config = await ticketConfig(guildOf(ctx).id);
		return reply(raw("```json\n" + JSON.stringify(config.main) + "\n```"));
	},
});

const diagnose = command({
	name: "ticket diagnose",
	docs: {
		usage: "ticket diagnose",
		description: "Use this command if tickets aren't working",
		examples: [],
	},
	args: {},
	requires: manageBot,
	async run(ctx): Promise<Response> {
		const config = await ticketConfig(guildOf(ctx).id);
		const next = await suggestions(ctx, config);
		return reply(raw("TODO    " + next.join("\n")));
	},
});

export {
	autoclose,
	category,
	creatorCanClose,
	deletetime,
	diagnose,
	dmOnClose,
	info,
	logs,
	ping,
	transcripts,
	welcome,
	withSuggestions,
};
