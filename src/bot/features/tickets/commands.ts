// The `ticket …` settings commands and /ticket. All need Manage Server or the bot manager
// role, except `ticket logs` (a notice that the old logs are gone). Each confirmation ends
// with the next step of the setup (`suggestions`).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { durationFormat } from "../../../lib/durationFormat";
import { unpingedRoles, type AllowedMentions } from "../../../lib/mentions";
import {
	arg,
	command,
	fail,
	raw,
	reply,
	type Ctx,
	type Requires,
	type Response,
	hasMentionEveryone,
	setterMentions,
	withWarnings,
	renderDocs,
} from "../../framework";
import { botPermissionsIn, guildOf } from "./dg";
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
			await renderDocs(
				ctx,
				"The next step is to set the category for tickets to be added to with.\n{CmdSummary|ticket category}\nMore info in {LinkDocs|/help/ticket/setup}",
			),
		];
	if (!main.invitation)
		return [
			await renderDocs(
				ctx,
				"The next step is to create an invitation message.\n{CmdSummary|ticket invitation}\nMore info in {LinkDocs|/help/ticket/setup}",
			),
		];
	if (!main.joinmsg)
		return [
			await renderDocs(
				ctx,
				"The next step is to set a join message. {Interpunct} will send it when a new ticket is created.\n{CmdSummary|ticket welcome}\nMore info in {LinkDocs|/help/ticket/setup}",
			),
		];
	return [
		"Ticketing is all set up! For more settings, check the docs: " +
			(await renderDocs(ctx, "{LinkDocs|/help/ticket}")),
		...(main.transcripts
			? []
			: [
					await renderDocs(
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

/**
 * A stored ticket text and what it may ping: @everyone and @here only if its setter has
 * Mention Everyone (otherwise they're taken out, with a warning), and the roles its setter
 * could ping (a warning names the others). Texts stored before this check keep pinging
 * what they mention.
 */
export function vetText(
	ctx: Ctx,
	text: string,
	what: string,
): { text: string; mentions: AllowedMentions | undefined; warnings: string[] } {
	const warnings: string[] = [];
	if (/@(everyone|here)/.test(text) && !hasMentionEveryone(ctx)) {
		warnings.push(
			"To include @everyone or @here in " +
				what +
				", you must have permission to MENTION_EVERYONE.",
		);
		text = text.replace(/@(everyone|here)/g, "$1");
	}
	if (!text) return { text, mentions: undefined, warnings };
	const mentions = setterMentions(ctx, text);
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
	slash: false,
	docs: {
		usage: "ticket welcome {Optional|message}",
		description: "Set the message sent at the top of every new ticket.",
		extendedDescription:
			"{Interpunct} sends a mention of the member who opened the ticket, then this message. In the message, {Code|\\{Mention\\}} mentions them and {Code|\\{Name\\}} is their username. If transcripts are on, the message adds that messages in the ticket are logged. Leave the message empty to remove it; tickets then say no welcome message has been set.\n\nRoles in the message are pinged only if they're mentionable or you have Mention Everyone. @everyone and @here need Mention Everyone.",
		examples: [
			{
				in: "ticket welcome Please describe your request.",
				out: "{Emoji|success} Success! Ticket welcome message set. (then the next setup step)",
			},
			{
				in: "ticket welcome",
				out: "{Emoji|success} Success! Ticket welcome message removed. (then the next setup step)",
			},
		],
	},
	args: {
		message: arg.optional(
			arg.words({
				description:
					"What to say in new tickets (leave empty to remove it)",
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
		return withWarnings(
			vetted.warnings.map((w) => raw(w)),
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
	slash: false,
	docs: {
		usage: "ticket ping {Optional|message}",
		description:
			"Mention your staff when a member writes their first message in their ticket.",
		extendedDescription:
			"Sent once per ticket, when the member who opened it first writes there. Staff messages don't trigger it. The text can be any message with mentions. Leave it empty to turn the ping off.\n\nRoles are pinged only if they're mentionable or you have Mention Everyone. @everyone and @here need Mention Everyone.",
		examples: [
			{
				in: "ticket ping @Moderators new ticket",
				out: "{Emoji|success} Success! Ticket ping set. (then the next setup step)",
			},
			{
				in: "ticket ping",
				out: "{Emoji|success} Success! Ticket ping removed. (then the next setup step)",
			},
		],
	},
	args: {
		who: arg.optional(
			arg.words({
				description:
					"Who to mention, like @Moderators, with any text (leave empty to turn it off)",
			}),
		),
	},
	requires: manageBot,
	async run(ctx, { who = "" }) {
		const vetted = vetText(ctx, who, "the ticket ping");
		const config = await updateTicketConfig(guildOf(ctx).id, (main) => {
			main.ping = vetted.text;
			main.pingMentions = vetted.mentions;
		});
		return withWarnings(
			vetted.warnings.map((w) => raw(w)),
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
	slash: false,
	docs: {
		usage: "ticket autoclose {Required|time}",
		description:
			"Close new tickets that the member who opened them never writes in.",
		extendedDescription:
			"A ticket where its member has sent a message is never closed automatically; staff messages don't count. {Interpunct} posts \"(time) inactivity\" and closes the ticket in its member's name. The setting applies to tickets opened after you change it. To turn it off, set the time to 0s. A time under a minute is lost if {Interpunct} restarts.",
		examples: [
			{
				in: "ticket autoclose 15m",
				out: "{Emoji|success} Success! Tickets will be automatically closed if no one has said anything after the time period. (then the next setup step)",
			},
			{
				in: "ticket autoclose 0s",
				out: "{Emoji|success} Success! Ticket autoclose removed. (then the next setup step)",
			},
		],
	},
	args: {
		time: arg.duration({
			description:
				"How long a ticket can stay without a message from its member, like 15m (0s turns it off)",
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
	slash: false,
	docs: {
		usage: "ticket deletetime {Required|time}",
		description:
			"Set how long a closed ticket stays before its channel is deleted.",
		extendedDescription:
			"The default is 1 minute; 0s sets it back to the default. Messages sent in this time are still copied to transcripts. A delete time under a minute is lost if {Interpunct} restarts: then press Close or react 🗑️ again.",
		examples: [
			{
				in: "ticket deletetime 2m",
				out: "{Emoji|success} Success! Tickets will deleted in 2 minutes after closing. (then the next setup step)",
			},
			{
				in: "ticket deletetime 0s",
				out: "{Emoji|success} Success! Ticket delete time set to default (1min). (then the next setup step)",
			},
		],
	},
	args: {
		time: arg.duration({
			description:
				"How long to wait after closing, like 1m (0s sets the default, 1 minute)",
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
	slash: false,
	docs: {
		usage: "ticket creatorcanclose {Required|yes or no}",
		description:
			"Choose whether members can close their own ticket after writing in it.",
		extendedDescription:
			"On (yes) by default. With no, a member can still close their ticket before writing in it, and members with Manage Channels can always close it. Anyone else who can see the ticket can close it either way.",
		examples: [
			{
				in: "ticket creatorcanclose no",
				out: "{Emoji|success} Success! The author of the ticket can only close it before they've sent any messages. (then the next setup step)",
			},
			{
				in: "ticket creatorcanclose yes",
				out: "{Emoji|success} Success! The author of the ticket can close it themselves (then the next setup step)",
			},
		],
	},
	args: {
		can: yesNo("Yes lets members close their own ticket at any time"),
	},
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
	slash: false,
	docs: {
		usage: "ticket dmonclose {Required|yes or no}",
		description:
			"Choose whether members get a DM when their ticket is closed.",
		extendedDescription:
			"On by default. The DM says who closed the ticket and links the invitation's channel (or names the server, when no invitation is set). Members who don't accept DMs from the server don't get it.",
		examples: [
			{
				in: "ticket dmonclose yes",
				out: "{Emoji|success} Success! The author of the ticket will be DMed when the ticket is closed. (then the next setup step)",
			},
		],
	},
	args: {
		dm: yesNo("Yes sends the member a DM when their ticket is closed"),
	},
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
		description: "Explain what replaced the discontinued ticket logs.",
		extendedDescription:
			"Ticket logs are discontinued. Use {Command|ticket transcripts} to save what is said in tickets.",
		examples: [],
		hidden: true,
	},
	// whatever was given (the old command took two channels) is ignored
	args: { ignored: arg.optional(arg.words({ description: "ignored" })) },
	async run(ctx) {
		return fail(
			raw(
				await renderDocs(
					ctx,
					"Ticket logs are discontinued: Discord now expires attachment links, so the log viewer couldn't open them. Use {Command|ticket transcripts} instead: it copies every message (and attachment) sent in a ticket into a channel.",
				),
			),
		);
	},
});

const transcripts = command({
	name: "ticket transcripts",
	slash: false,
	docs: {
		usage: "ticket transcripts {Required|channel}",
		description: "Copy every message sent in tickets into a channel.",
		extendedDescription:
			"Each message is copied as \"@member's ticket: [@author]: message\", with its first embed and its attachments uploaded again. Edits and deletions aren't copied. Members see a note in new tickets that their messages are logged. {Interpunct} needs View Channel and Send Messages in the transcripts channel. There's no way to turn transcripts off except {Command|ticket disable}.",
		examples: [
			{
				in: "ticket transcripts #transcripts",
				out: "{Emoji|success} Success! Messages people send in tickets will be copied into {Channel|transcripts} (then the next setup step)",
			},
		],
	},
	args: {
		log_channel: arg.channel({
			description: "The channel to copy ticket messages into",
		}),
	},
	requires: manageBot,
	async run(ctx, { log_channel: channel }) {
		const perms = botPermissionsIn(ctx, channel.id);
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

/** Why tickets can't be made in the category: its permissions, or mine there. */
export function categoryProblem(
	ctx: Ctx,
	categoryId: string,
): string | undefined {
	const guildId = guildOf(ctx).id;
	const at = "<#" + categoryId + ">";
	const everyone = ctx.guilds
		.overwrites(categoryId)
		?.find((o) => o.id === guildId);
	if (!everyone)
		return `Make sure your permissions for ${at} are set up like this: ${SETUP_SCREENSHOT}`;
	if (everyone.allow & P.ViewChannel)
		return `@everyone must not be allowed to Read Text Channels & See Voice Channels in ${at}. Your permissions should look something like this: ${SETUP_SCREENSHOT}`;
	if (everyone.deny & P.SendMessages)
		return `@everyone needs to be allowed to send messages in ${at}. https://i.imgur.com/UkAp4ZW.png`;
	const perms = botPermissionsIn(ctx, categoryId) ?? 0n;
	if (!(perms & P.ViewChannel))
		return `I need permission to View Channels in ${at}. Check that my permissions and channel overwrites are correct.`;
	if (!(perms & P.ManageChannels))
		return `I need permission to MANAGE CHANNELS in ${at}. Check that my permissions and channel overwrites are correct.`;
	return undefined;
}

const category = command({
	name: "ticket category",
	slash: false,
	docs: {
		usage: "ticket category {Required|category}",
		description: "Set the category that new tickets are created in.",
		extendedDescription:
			'{Interpunct} checks the category\'s permissions before saving:\n- @everyone must have an overwrite that doesn\'t allow View Channel and doesn\'t deny Send Messages.\n- {Interpunct} needs View Channel and Manage Channels there.\nSee {LinkDocs|/help/ticket/setup} for the permissions to set. The category doesn\'t have to be empty. In the text form, give the category\'s name (any capitalization), mention or ID.\n\n{Heading|Common problems}\n- "@everyone must not be allowed to Read Text Channels…" → Turn off View Channel for @everyone on the category.\n- "Make sure your permissions for #… are set up like this" → The category has no overwrite for @everyone. Add one, and turn off View Channel in it.\n- "@everyone needs to be allowed to send messages in #…" → In @everyone\'s overwrite on the category, set Send Messages to neutral (/) or turn it on.\n- "I need permission to View Channels" → Add an overwrite for {Interpunct}\'s role on the category, and turn on View Channel in it.\n- "I need permission to MANAGE CHANNELS" → In {Interpunct}\'s overwrite on the category, turn on Manage Channels.',
		examples: [
			{
				in: "ticket category TICKETS",
				out: "{Emoji|success} Success! Tickets will be created in the {Channel|TICKETS} channel. (then the next setup step)",
			},
			{
				in: "ticket category NOPE",
				out: "{Emoji|failure} I could not find a category with that name. Make sure you have made a category and its permissions look like this: https://i.imgur.com/IgmAku7.png",
			},
		],
	},
	args: {
		category: arg.channelByName({
			description: "The category for ticket channels",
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
		const problem = categoryProblem(ctx, found.id);
		if (problem) return fail(raw(problem));
		const at = "<#" + found.id + ">";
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
		description: "Show the ticket settings as raw JSON, for debugging.",
		examples: [],
		hidden: true,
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
	slash: false,
	docs: {
		usage: "ticket diagnose",
		description: "Show the next missing step of your ticket setup.",
		extendedDescription:
			"It doesn't check permissions yet; for permission problems see {LinkDocs|/help/ticket}.",
		examples: [
			{
				in: "ticket diagnose",
				out: "Ticketing is all set up! For more settings, check the docs: {Command|help ticket}",
			},
		],
	},
	args: {},
	requires: manageBot,
	async run(ctx): Promise<Response> {
		const config = await ticketConfig(guildOf(ctx).id);
		const next = await suggestions(ctx, config);
		return reply(raw(next.join("\n")));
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
