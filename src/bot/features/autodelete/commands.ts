// /autodelete: add, list and remove rules. Slash only: `ip!autodelete …` is a different
// command (other syntax and permissions) that stays on the old router until it is ported
// onto these (plans/framework.md, G1). Its help pages are at the paths these would take,
// so these have none.

import { ChannelType } from "discord-api-types/v10";
import { pausedNote } from "../../../autodeletePause";
import { printrule } from "../../../commands/channelmanagement";
import type { AutodeleteRule, AutodeleteRuleNoID } from "../../../Database";
import { durationFormat } from "../../../durationFormat";
import {
	arg,
	command,
	fail,
	raw,
	reply,
	type Choice,
	type Ctx,
	type Requires,
	type Response,
} from "../../framework";
import { addRule, listRules, removeRule } from "./storage";

const slashOnly = (description: string) =>
	({
		text: false,
		docs: { page: false, description },
		errorStyle: "fancy", // libfancy's `× Error:`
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

async function add(
	ctx: Ctx,
	rule: AutodeleteRuleNoID & { duration: number },
): Promise<Response> {
	const guildId = ctx.guild!.id; // requires.guild
	const added = await addRule(guildId, rule);
	if ("limit" in added)
		return fail(
			raw(
				`This server has reached its autodelete limit (${added.limit}).\n` +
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
	);
}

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

const remove = command({
	name: "autodelete remove",
	...slashOnly("Remove an autodelete or autopublish rule by its number."),
	args: {
		rule: arg.refine(
			arg.word({
				description: "The rule's number from autodelete list",
				autocomplete: suggestRules,
			}),
			{
				parse: (w) => {
					const number = /^[0-9]+/.exec(w)?.[0];
					return number === undefined ? undefined : Number(number);
				},
				error: "no rule specified",
			},
		),
	},
	requires: manageBot,
	async run(ctx, { rule }) {
		return (await removeRule(ctx.guild!.id, rule))
			? reply(raw("✓ Removed rule"))
			: fail(raw(`Could not find rule ${rule}?`));
	},
});

const list = command({
	name: "autodelete list",
	...slashOnly(
		"List this server's autodelete and autopublish rules, with their numbers.",
	),
	args: {},
	requires: manageBot,
	async run(ctx) {
		const rules = await listRules(ctx.guild!.id);
		return reply(
			raw(
				"Autodelete Rules:\n(Remove with /autodelete remove)\n" +
					rules
						.map((r) => `${r.id} - ${printrule(r)}${pausedNote(r)}`)
						.join("\n"),
			),
		);
	},
});

export const commands = [
	addChannel,
	addPrefix,
	addRole,
	addUser,
	addTextOnly,
	remove,
	list,
];
