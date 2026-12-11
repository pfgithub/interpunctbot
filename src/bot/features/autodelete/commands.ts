// autodelete: add, list and remove rules. On slash, adding is one subcommand per kind of
// rule (/autodelete add channel …); on text it is one command that takes the duration first
// and then the kind (`autodelete add 10s channel #general`). The text and slash forms check
// different permissions (`text.requires`), as they did before they shared these commands.

import { ChannelType } from "discord-api-types/v10";
import { pausedNote } from "./pause";
import type { AutodeleteRule, AutodeleteRuleNoID } from "../../../Database";
import { durationFormat } from "../../../lib/durationFormat";
import {
	arg,
	command,
	escapeLikeOldRouter,
	fail,
	raw,
	reply,
	type Choice,
	type Ctx,
	type Requires,
	type Response,
} from "../../framework";
import { printrule } from "./rules";
import { addRule, listRules, removeRule } from "./storage";

const slashOnly = (description: string) =>
	({
		text: false,
		docs: { page: false, description },
		errorStyle: "fancy", // `× Error:`, as its users know it
	}) as const;

const timeArg = () =>
	arg.duration({
		description:
			"How long after a message is sent to delete it, like 10s, 5m or 1h",
	});
const ruleChannel = (description: string) =>
	arg.channel({
		description,
		types: [ChannelType.GuildText, ChannelType.GuildVoice],
	});

/**
 * Adding a rule: Manage Server (or the manage-bot role) and Manage Messages, both
 * server-wide; the bot needs Manage Messages where the rule deletes.
 */
const addRequires = (bot: Requires["bot"]): Requires => ({
	guild: true,
	runner: ["manage_bot", "manage_messages"],
	bot,
});
const inTheChannel = addRequires({ in: "channel", perms: ["manage_messages"] });
const inTheServer = addRequires({
	guildWide: true,
	perms: ["manage_messages"],
});

/** The text commands: Manage Channels and Manage Server (or the manage-bot role). */
const textRequires: Requires = {
	guild: true,
	runner: ["manage_channels", "manage_bot"],
};

async function add(
	ctx: Ctx,
	rule: AutodeleteRuleNoID & { duration: number },
): Promise<Response> {
	const guildId = ctx.guild!.id; // requires.guild
	const text = ctx.surface === "text";
	const added = await addRule(guildId, rule);
	if ("limit" in added)
		return fail(
			raw(
				text
					? `This server has reached its autodelete limit (${added.limit}).\n` +
							"> List autodelete rules with /autodelete list and remove any you aren't using with /autodelete remove\n" +
							`> If you really need more, ask on the support server and include your server id which is \`${guildId}\`\n` +
							"> <https://discord.gg/fYFZCaG25k>"
					: `This server has reached its autodelete limit (${added.limit}).\n` +
							"> To increase this limit, ask on the support server\n" +
							`> Make sure to include your server id which is \`${guildId}\`\n` +
							"> https://discord.gg/fYFZCaG25k",
			),
		);
	return reply(
		raw(
			`These types of messages will be automatically deleted after ${durationFormat(rule.duration)}.\n` +
				`> To remove this rule, \`ip!autodelete remove ${added.id}\``,
		),
		{ tone: text ? "success" : undefined },
	);
}

const addText = command({
	name: "autodelete add",
	slash: false, // one subcommand per kind of rule, below
	docs: {
		usage: "autodelete add {Required|duration} {Required|channel, user, role, prefix or textonly} {Required|target}",
		description:
			"Add a rule that deletes certain messages a set time after they're sent. A server can have 30 rules. The text form takes the time first, then the kind of rule: {Command|autodelete add} 10s channel {Channel|general}.",
		extendedDescription: `{Heading|Kinds of rule}
A rule covers one of these:
{LinkSummary|/help/autodelete/add/channel}
{LinkSummary|/help/autodelete/add/user}
{LinkSummary|/help/autodelete/add/role}
{LinkSummary|/help/autodelete/add/prefix}
{LinkSummary|/help/autodelete/add/textonly}

{Heading|Who can use it}
- The slash form needs Manage Server (or the bot manager role) and Manage Messages. {Interpunct} needs Manage Messages in the rule's channel, or in the server for user, role and prefix rules.
- The text form needs Manage Server (or the bot manager role) and Manage Channels. {Interpunct} needs Manage Messages in the channel where you use the command.

{Heading|Common problems}
- "This server has reached its autodelete limit (30)" → remove the rules you don't use with {Command|autodelete remove}, or ask on the support server.`,
		examples: [
			{
				in: "autodelete add 1s channel #auto",
				out: "{Atmention|you}, {Emoji|success} These types of messages will be automatically deleted after 1 second.\n> To remove this rule, `ip!autodelete remove 1`",
			},
			{
				in: "autodelete add 1s prefix https://tenor.com/",
				out: "{Atmention|you}, {Emoji|success} These types of messages will be automatically deleted after 1 second.\n> To remove this rule, `ip!autodelete remove 2`",
			},
		],
	},
	args: {
		time: arg.duration({
			description:
				"How long after a message is sent to delete it, like 10s, 5m or 1h",
		}),
		rule: arg.tagged({
			description:
				"What the rule covers: channel, user, role, prefix or textonly, then which one",
			kinds: {
				prefix: arg.words({
					description:
						"The text the messages start with, like https://tenor.com/ (upper and lower case must match)",
				}),
				user: arg.user({
					description: "The user or bot whose messages to delete",
				}),
				channel: arg.channel({
					description: "The channel to delete messages in",
				}),
				role: arg.role({
					description: "The role whose members' messages to delete",
					fuzzy: true,
				}),
				textonly: arg.channel({
					description: "The channel to delete text-only messages in",
				}),
			},
		}),
	},
	requires: { ...textRequires, bot: ["manage_messages"] },
	run(ctx, { time, rule }) {
		const duration = time;
		switch (rule.tag) {
			case "prefix":
				if (!rule.value) return fail("Expected prefix bad");
				return add(ctx, {
					type: "prefix",
					prefix: rule.value,
					duration,
				});
			case "user":
				return add(ctx, {
					type: "user",
					user: rule.value.id,
					duration,
				});
			case "channel":
				return add(ctx, {
					type: "channel",
					channel: rule.value.id,
					duration,
				});
			case "role":
				return add(ctx, {
					type: "role",
					role: rule.value.id,
					duration,
				});
			case "textonly":
				return add(ctx, {
					type: "textonly",
					channel: rule.value.id,
					duration,
				});
		}
	},
});

const addChannel = command({
	name: "autodelete add channel",
	...slashOnly(
		"Delete every message in a channel a set time after it's sent.",
	),
	args: {
		channel: ruleChannel(
			"The channel to delete messages in (a text channel or a voice channel's chat)",
		),
		time: timeArg(),
	},
	requires: inTheChannel,
	run: (ctx, { channel, time }) =>
		add(ctx, { type: "channel", channel: channel.id, duration: time }),
});

const addPrefix = command({
	name: "autodelete add prefix",
	...slashOnly(
		"Delete messages that start with certain text, in every channel, after a set time.",
	),
	args: {
		prefix: arg.words({
			description:
				"The text the messages start with, like https://tenor.com/ (upper and lower case must match)",
		}),
		time: timeArg(),
	},
	requires: inTheServer,
	run: (ctx, { prefix, time }) =>
		add(ctx, { type: "prefix", prefix, duration: time }),
});

const addRole = command({
	name: "autodelete add role",
	...slashOnly(
		"Delete every message from members with a role, in every channel, after a set time.",
	),
	args: {
		role: arg.role({
			description: "The role whose members' messages to delete",
		}),
		time: timeArg(),
	},
	requires: inTheServer,
	run: (ctx, { role, time }) =>
		add(ctx, { type: "role", role: role.id, duration: time }),
});

const addUser = command({
	name: "autodelete add user",
	...slashOnly(
		"Delete every message from one user or bot, in every channel, after a set time.",
	),
	args: {
		user: arg.user({
			description: "The user or bot whose messages to delete",
		}),
		time: timeArg(),
	},
	requires: inTheServer,
	run: (ctx, { user, time }) =>
		add(ctx, { type: "user", user: user.id, duration: time }),
});

const addTextOnly = command({
	name: "autodelete add textonly",
	...slashOnly(
		"Delete messages without links, files or embeds in a channel after a set time.",
	),
	args: {
		channel: ruleChannel("The channel to delete text-only messages in"),
		time: timeArg(),
	},
	requires: inTheChannel,
	run: (ctx, { channel, time }) =>
		add(ctx, { type: "textonly", channel: channel.id, duration: time }),
});

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

/** A rule in a suggestion: "3 - #general after 1 hour". Its number comes first. */
function suggestion(rule: AutodeleteRule, ctx: Ctx): string {
	const channelName =
		rule.type === "channel"
			? ctx.guilds.channel(rule.channel)?.name
			: undefined;
	const what =
		rule.type !== "channel"
			? rule.type
			: channelName === undefined
				? "channel"
				: "#" + channelName;
	const when =
		typeof rule.duration === "number"
			? "after " + durationFormat(rule.duration)
			: rule.duration.type === "autopublish"
				? "automatically publish"
				: "?" + rule.duration.type;
	return `${rule.id} - ${what} ${when}`;
}

async function suggestRules(typed: string, ctx: Ctx): Promise<Choice[]> {
	if (!ctx.guild) throw new Error("no guild id");
	const number = /^[0-9]+/.exec(typed)?.[0];
	return (await listRules(ctx.guild.id))
		.map((rule) => suggestion(rule, ctx))
		.filter((s) => number === undefined || s.startsWith(number))
		.map((s) => ({ name: s, value: s }));
}

/** `ip!` or the server's prefix, for the text replies' command names */
async function prefixOf(ctx: Ctx): Promise<string> {
	return await ctx.guild!.settings.getPrefix();
}

const remove = command({
	name: "autodelete remove",
	docs: {
		usage: "autodelete remove {Required|rule number}",
		description:
			"Remove an autodelete or autopublish rule by its number. Find the number with {Command|autodelete list}; the slash form also suggests your rules as you type. Messages already waiting to be deleted are still deleted.",
		extendedDescription: `{Heading|Who can use it}
Manage Server or the bot manager role. The text form also needs Manage Channels.

{Heading|Common problems}
- "Autodelete rule not found?" → the number is wrong, or the rule was already removed. Check {Command|autodelete list}.`,
		examples: [
			{
				in: "autodelete remove 1",
				out: "{Atmention|you}, {Emoji|success} Autodelete rule removed",
			},
			{
				custom: "{ExampleUserMessageNoPfx|/autodelete remove rule:2}\n{ExampleBotMessage|✓ Removed rule}\n{ExampleUserMessageNoPfx|/autodelete remove rule:2}\n{ExampleBotMessage|× Error: Could not find rule 2?}",
			},
		],
	},
	errorStyle: "fancy", // `× Error:` on slash, as its users know it
	args: {
		rule: arg.refine(
			arg.word({
				description: "The rule's number from autodelete list",
				autocomplete: suggestRules,
			}),
			{
				// the slash suggestions are "1 - #auto after 1 second": the number comes first
				parse: (w) => {
					const number = /^[0-9]+/.exec(w)?.[0];
					return number === undefined ? undefined : Number(number);
				},
				error: "no rule specified",
				page: "/arg/number/not-found",
			},
		),
	},
	requires: manageBot,
	text: { requires: textRequires },
	async run(ctx, { rule }) {
		const removed = await removeRule(ctx.guild!.id, rule);
		if (ctx.surface !== "text")
			return removed
				? reply(raw("✓ Removed rule"))
				: fail(raw(`Could not find rule ${rule}?`));
		if (removed)
			return reply("Autodelete rule removed", { tone: "success" });
		return fail(
			raw(
				"Autodelete rule not found? " +
					ctx.docs.toDiscord("{Command|autodelete list}", {
						slash: false,
						prefix: await prefixOf(ctx),
					}),
			),
		);
	},
});

const list = command({
	name: "autodelete list",
	docs: {
		usage: "autodelete list",
		description:
			"List this server's autodelete and autopublish rules, with their numbers. Each line shows the rule's number (for {Command|autodelete remove}), what it deletes, and the channels where it's paused because {Interpunct} lacks Manage Messages. The list is posted in the channel for everyone to see.",
		extendedDescription: `{Heading|Who can use it}
Manage Server or the bot manager role. The text form also needs Manage Channels.`,
		examples: [
			{
				in: "autodelete list",
				out: "{Atmention|you}, Autodelete Rules:\n`ip!autodelete remove 1` - Remove messages in {Channel|auto} after 1 second\n`ip!autodelete remove 2` - Remove messages starting with !! after 5 minutes",
			},
			{
				custom: "A rule that is paused because {Interpunct} lost Manage Messages:\n{ExampleUserMessageNoPfx|/autodelete list}\n{ExampleBotMessage|Autodelete Rules:\n(Remove with /autodelete remove)\n1 - Remove messages in {Channel|auto} after 1 second\n  ⏸ Paused in {Channel|auto}: inter·punct needs the **Manage Messages** permission there. It resumes by itself with the next matching message once it has it.}",
			},
		],
	},
	errorStyle: "fancy", // `× Error:` on slash, as its users know it
	args: {},
	requires: manageBot,
	text: { requires: textRequires },
	async run(ctx) {
		const rules = await listRules(ctx.guild!.id);
		if (ctx.surface !== "text")
			return reply(
				raw(
					"Autodelete Rules:\n(Remove with /autodelete remove)\n" +
						rules
							.map(
								(r) =>
									`${r.id} - ${printrule(r)}${pausedNote(r)}`,
							)
							.join("\n"),
				),
			);
		const prefix = escapeLikeOldRouter(await prefixOf(ctx));
		return reply(
			raw(
				"Autodelete Rules:\n" +
					rules
						.map(
							(r) =>
								`\`${prefix}autodelete remove ${r.id}\` - ${printrule(r)}${pausedNote(r)}`,
						)
						.join("\n"),
			),
		);
	},
});

export const commands = [
	addText,
	addChannel,
	addPrefix,
	addRole,
	addUser,
	addTextOnly,
	remove,
	list,
];
