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
	arg.duration({ description: "How long until the message gets removed?" });
const ruleChannel = () =>
	arg.channel({
		description: "Channel to delete messages in",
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
		"Automatically remove messages in a channel after a certain time period",
	),
	args: { channel: ruleChannel(), time: timeArg() },
	requires: inTheChannel,
	run: (ctx, { channel, time }) =>
		add(ctx, { type: "channel", channel: channel.id, duration: time }),
});

const addPrefix = command({
	name: "autodelete add prefix",
	...slashOnly(
		"Automatically remove messages starting with a certain prefix after a certain time period",
	),
	args: {
		prefix: arg.words({
			description: "Prefix to remove messages starting with",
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
		"Automatically remove messages from anyone with a certian role after a certain time period",
	),
	args: {
		role: arg.role({
			description: "Role to delete messages from people who have",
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
		"Automatically remove messages from a certain user after a certain time period",
	),
	args: {
		user: arg.user({ description: "User to delete messages from" }),
		time: timeArg(),
	},
	requires: inTheServer,
	run: (ctx, { user, time }) =>
		add(ctx, { type: "user", user: user.id, duration: time }),
});

const addTextOnly = command({
	name: "autodelete add textonly",
	...slashOnly(
		"Automatically remove messages in a channel that do not have any attachments or links",
	),
	args: { channel: ruleChannel(), time: timeArg() },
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
	...slashOnly("Remove an autodelete rule"),
	args: {
		rule: arg.refine(
			arg.word({
				description: "Which rule?",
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
	...slashOnly("List autodelete rules"),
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
