// The quickrank setup commands (`quickrank …`, /quickrank): names, times, emojis and
// provides for roles, the quickrank role, removing a role, and the list.

import { isPrototypeKey } from "../../../lib/safekeys";
import {
	arg,
	canManageRole,
	command,
	denial,
	docsError,
	fail,
	manageRoleError,
	raw,
	reply,
	roleDisplay,
	type Ctx,
	type Requires,
	type Response,
} from "../../framework";
import { humanList } from "../../../lib/text";
import {
	quickrankConfig,
	quickrankRoles,
	updateQuickrankConfig,
} from "./storage";
import { isQuickrankManager } from "./grant";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

/** requires.guild */
const guildOf = (ctx: Ctx) => ctx.guild!;

const done = (text: string) => reply(raw(text), { tone: "success" });

const roleArg = (description: string) => arg.role({ description, fuzzy: true });

/**
 * The checks every add command makes on the role it gives: that the runner and the bot may
 * give it. undefined if they may.
 */
async function cantGive(
	ctx: Ctx,
	roleId: string,
	who: readonly ("runner" | "bot")[] = ["runner", "bot"],
): Promise<Response | undefined> {
	for (const w of who) {
		const can = canManageRole(ctx, roleId, w);
		if (can !== true) return await manageRoleError(ctx, w, can);
	}
	return undefined;
}

/**
 * Roles nobody can give: @everyone (everyone has it) and an integration's own roles (a
 * bot's, the booster role), which Discord refuses to give.
 */
function notARank(ctx: Ctx, roleIds: readonly string[]): Response | undefined {
	const guildId = guildOf(ctx).id;
	for (const id of roleIds) {
		if (id === guildId) return fail("@everyone can't be a rank.");
		if (ctx.guilds.role(guildId, id)?.managed)
			return fail(
				"That role belongs to an integration (like a bot's own role or the Server Booster role), so I can't give it.",
			);
	}
	return undefined;
}

const addNamed = command({
	name: "quickrank add named",
	docs: {
		path: "/help/quickrank/name",
		usage: "quickrank add named {Required|name} {Required|role}",
		description: "Give a role a name to use with the rank command.",
		extendedDescription:
			"Names aren't case sensitive and can't contain commas. Each name gives one role. In the text form, put a name with spaces in backticks, like {Code|`gold pot`}. You need Manage Server (or the bot manager role), and Manage Roles with your highest role above the role.",
		examples: [
			{
				in: "quickrank add named sub-10 {Role|SUB-10}",
				out: "{Emoji|success} Done!",
			},
		],
	},
	args: {
		name: arg.backtick({
			description: "The name to type after rank, like sub-10 (no commas)",
		}),
		role: roleArg("The role the name gives"),
	},
	requires: manageBot,
	async run(ctx, { name, role }) {
		const guild = guildOf(ctx);
		const unusable = notARank(ctx, [role.id]);
		if (unusable) return unusable;
		const refused = await cantGive(ctx, role.id);
		if (refused) return refused;
		if (name.includes(","))
			return await docsError(
				ctx,
				"/errors/quickrank/name/comma-not-allowed",
			);
		const key = name.toLowerCase();
		if (isPrototypeKey(key))
			return fail("That name is reserved. Pick a different name.");
		const added = await updateQuickrankConfig(guild.id, (config) => {
			// eslint-disable-next-line local/no-proto-key-lookup -- nameAlias is null-prototype (Database.getQuickrank)
			if (config.nameAlias[key]) return false;
			config.nameAlias[key] = { name, role: role.id };
			return true;
		});
		if (!added)
			return await docsError(ctx, "/errors/quickrank/name-already-used");
		return done("Done!");
	},
});

const addTime = command({
	name: "quickrank add time",
	slash: false,
	docs: {
		path: "/help/quickrank/time",
		usage: "quickrank add time {Required|<time} {Required|role}",
		description: "Give a role a time limit so rank sub-N gives it.",
		extendedDescription:
			'With <10m, {Command|rank @member sub-N} gives the role when N is 10 or less. Only < works. You need Manage Server (or the bot manager role), and Manage Roles with your highest role above the role.\n\n{Heading|Common problems}\n- "Only < times work…" → Put < before the time, like <10m.',
		examples: [
			{
				in: "quickrank add time <10m {Role|SUB-10}",
				out: "{Emoji|success} Done!",
			},
		],
	},
	args: {
		compare: arg.oneOf({
			description: "<, with no space before the time",
			values: { "<": "<", ">": ">" },
			noSpace: true,
		}),
		time: arg.duration({ description: "A time, like 10m" }),
		role: roleArg("The role to give"),
	},
	requires: manageBot,
	async run(ctx, { compare, time, role }) {
		const guild = guildOf(ctx);
		// rank sub-N says the time was under N minutes: only an upper limit fits that
		if (compare === ">")
			return fail(
				raw(
					"Only < times work: rank sub-N gives the role when N minutes is at most the time, like <10m.",
				),
			);
		const unusable = notARank(ctx, [role.id]);
		if (unusable) return unusable;
		const refused = await cantGive(ctx, role.id);
		if (refused) return refused;
		await updateQuickrankConfig(guild.id, (config) => {
			config.timeAlias.push({ ms: time, ltgt: compare, role: role.id });
		});
		return done("Done!");
	},
});

const addReaction = command({
	name: "quickrank add reaction",
	docs: {
		path: "/help/quickrank/reaction",
		usage: "quickrank add reaction {Required|emoji} {Required|role}",
		description:
			"Give a role an emoji that moderators react with to rank someone.",
		extendedDescription:
			"Use a custom emoji from this server. To rank, react with the emoji on the member's message, then click the ✅ {Interpunct} adds within a minute. You need Manage Server (or the bot manager role), and Manage Roles with your highest role above the role.",
		examples: [
			{
				in: "quickrank add reaction {Emoji|sub10} {Role|SUB-10}",
				out: "{Emoji|success} Done!",
			},
		],
	},
	args: {
		reaction: arg.emoji({
			description: "A custom emoji from this server",
		}),
		role: roleArg("The role the emoji gives"),
	},
	requires: manageBot,
	async run(ctx, { reaction, role }) {
		const guild = guildOf(ctx);
		const unusable = notARank(ctx, [role.id]);
		if (unusable) return unusable;
		const refused = await cantGive(ctx, role.id);
		if (refused) return refused;
		const added = await updateQuickrankConfig(guild.id, (config) => {
			if (config.emojiAlias[reaction.id]) return false;
			config.emojiAlias[reaction.id] = { role: role.id };
			return true;
		});
		if (!added)
			return await docsError(ctx, "/errors/quickrank/emoji-already-used");
		return done("Done!");
	},
});

const addProvides = command({
	name: "quickrank add provides",
	docs: {
		path: "/help/quickrank/provides",
		usage: "quickrank add provides {Required|role} -> {Required|role given with it}",
		description: "Make one quickrank role also give another role.",
		extendedDescription:
			"Chains work: if SUB-10 gives SUB-15 and SUB-15 gives SUB-20, ranking SUB-10 gives all three. This also applies to reaction ranking. You need Manage Server (or the bot manager role), and Manage Roles with your highest role above the second role.",
		examples: [
			{
				in: "quickrank add provides {Role|SUB-10} -> {Role|SUB-15}",
				out: "{Emoji|success} done",
			},
			{
				custom: "Again:\n{ExampleUserMessage|quickrank add provides {Role|SUB-10} -> {Role|SUB-15}}\n{ExampleBotMessage|{Emoji|failure} already provides :x: bad.}",
			},
		],
	},
	args: {
		role1: arg.before("->", roleArg("The role that gives another one"), {
			page: "/help/quickrank/provides",
		}),
		role2: roleArg("The role given along with the first"),
	},
	requires: manageBot,
	async run(ctx, { role1, role2 }) {
		const guild = guildOf(ctx);
		const unusable = notARank(ctx, [role1.id, role2.id]);
		if (unusable) return unusable;
		const refused =
			(await cantGive(ctx, role2.id, ["runner"])) ??
			(await cantGive(ctx, role1.id, ["bot"])) ??
			(await cantGive(ctx, role2.id, ["bot"]));
		if (refused) return refused;
		const added = await updateQuickrankConfig(guild.id, (config) => {
			const provides = (config.providesAlias[role1.id] ??= []);
			if (provides.some((p) => p.role === role2.id)) return false;
			provides.push({ role: role2.id });
			return true;
		});
		if (!added) return fail("already provides :x: bad.");
		return done("done");
	},
});

const setRole = command({
	name: "quickrank set role",
	docs: {
		path: "/help/quickrank/role",
		usage: "quickrank set role {Required|role}",
		description:
			"Let members with a role give quickrank roles without Manage Roles.",
		extendedDescription:
			"Members with this role can give every quickrank role to anyone, so don't add admin roles to quickrank. There's one quickrank role: setting another replaces it, and it can't be removed. You need Manage Server (or the bot manager role), and you must be able to give every role quickrank gives.",
		examples: [
			{
				in: "quickrank set role {Role|Verifiers}",
				out: "{Emoji|success} Quickrank role set to {Role|Verifiers}! Members with the {Role|Verifiers} role can give any user these roles with quickrank: {Role|SUB-10}",
			},
		],
	},
	args: {
		role: roleArg("Members with this role can rank without Manage Roles"),
	},
	requires: manageBot,
	async run(ctx, { role }) {
		const guild = guildOf(ctx);
		const outcome = await updateQuickrankConfig(guild.id, (config) => {
			const given = [...quickrankRoles(config)];
			// whoever sets the role must be able to give every role it lets others give
			for (const id of given) {
				if (!ctx.guilds.role(guild.id, id)) continue;
				const can = canManageRole(ctx, id, "runner");
				if (can !== true) return { refused: can };
			}
			config.managerRole = role.id;
			return { given };
		});
		if (outcome.refused)
			return await manageRoleError(ctx, "runner", outcome.refused);
		const { given } = outcome;
		const mention = `<@&${role.id}>`;
		return done(
			`Quickrank role set to ${mention}! Members with the ${mention} role can give any user ` +
				(given.length === 0
					? "roles with quickrank. Quickrank is not yet configued."
					: "these roles with quickrank: " +
						list(
							given.map((id) => `<@&${id}>`),
							"and",
						)),
		);
	},
});

const removeRole = command({
	name: "quickrank remove role",
	slash: { name: "quickrank remove" },
	docs: {
		path: "/help/quickrank/remove/role",
		usage: "quickrank remove role {Required|role}",
		description:
			"Remove a role's names, emoji, times and provides from quickrank.",
		extendedDescription:
			"Other roles that provide this role keep doing so: remove those with {Command|quickrank remove role} on them. You need Manage Server (or the bot manager role).",
		examples: [
			{
				in: "quickrank remove role {Role|SUB-10}",
				out: "{Emoji|success} ok. (gone @SUB-10) (removed 2 roles.)",
			},
			{
				custom: "Again:\n{ExampleUserMessage|quickrank remove role {Role|SUB-10}}\n{ExampleBotMessage|{Emoji|failure} not ok:( not gone @SUB-10 ):}",
			},
		],
	},
	args: { role: roleArg("The role to remove from quickrank") },
	requires: manageBot,
	async run(ctx, { role }) {
		const guild = guildOf(ctx);
		const removed = await updateQuickrankConfig(guild.id, (config) => {
			let count = 0;
			for (const [emoji, rule] of Object.entries(config.emojiAlias))
				if (rule.role === role.id) {
					delete config.emojiAlias[emoji];
					count++;
				}
			for (const [name, rule] of Object.entries(config.nameAlias))
				if (rule.role === role.id) {
					delete config.nameAlias[name];
					count++;
				}
			if (config.providesAlias[role.id]) {
				delete config.providesAlias[role.id];
				count++;
			}
			const times = config.timeAlias.length;
			config.timeAlias = config.timeAlias.filter(
				(t) => t.role !== role.id,
			);
			count += times - config.timeAlias.length;
			return count;
		});

		const shown = roleDisplay(ctx.guilds, guild.id, role.id);
		if (!removed) return fail(raw(`not ok:( not gone ${shown} ):`));
		return done(`ok. (gone ${shown}) (removed ${removed} roles.)`);
	},
});

/** "a, b, or c", or that the list is empty. */
const list = (items: readonly string[], joiner: "and" | "or") =>
	humanList(items, joiner, "*Empty list oops*");

const listCommand = command({
	name: "quickrank list",
	docs: {
		path: "/help/quickrank/list",
		usage: "quickrank list",
		description: "Show every quickrank role and how to give it.",
		extendedDescription:
			"You need Manage Server, the bot manager role, or the quickrank role.",
		examples: [
			{
				in: "quickrank list",
				out: "Users with permission to manage roles are allowed to use quickrank\n- {Role|SUB-10}: react with {Emoji|sub10}✅ or use the command {Command|rank @user sub-10}. This role also gives {Role|SUB-15} when given with quickrank.\n- {Role|SUB-15}: use the command {Command|rank @user sub-15}.",
			},
		],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const guild = guildOf(ctx);
		const config = await quickrankConfig(guild.id);
		if (!isQuickrankManager(config, ctx.user.roles)) {
			const denied = await denial(ctx, manageBot);
			if (denied) return fail(denied);
		}

		type Ways = {
			emoji?: string;
			name?: string;
			ms?: number;
			provides?: string[];
		};
		const byRole = new Map<string, Ways>();
		const ways = (roleId: string) => {
			let w = byRole.get(roleId);
			if (!w) byRole.set(roleId, (w = {}));
			return w;
		};
		for (const [emojiId, rule] of Object.entries(config.emojiAlias)) {
			const name = ctx.guilds.hasEmoji(guild.id, emojiId)
				? (await ctx.discord.emoji(guild.id, emojiId)).name
				: "unknown";
			ways(rule.role).emoji = `<:${name}:${emojiId}>`;
		}
		for (const [name, rule] of Object.entries(config.nameAlias))
			ways(rule.role).name = name;
		// > rules (stored before they were refused) are never used by rank
		for (const rule of config.timeAlias)
			if (rule.ltgt === "<") ways(rule.role).ms = rule.ms;
		for (const [roleId, provides] of Object.entries(config.providesAlias))
			ways(roleId).provides = provides.map((p) => p.role);
		if (!byRole.size)
			return fail("Quickrank has not been set up yet on this server.");

		const prefix = await guild.settings.getPrefix();
		const commandText = (dg: string) =>
			ctx.docs.toDiscord(`{Command|${dg}}`, {
				slash: ctx.surface !== "text",
				prefix,
			});
		// highest first; roles that are gone first of all
		const position = (id: string) =>
			ctx.guilds.role(guild.id, id)?.position ?? 1000000;
		const lines = [...byRole]
			.sort(([a], [b]) => position(b) - position(a))
			.map(([roleId, w]) => {
				const methods: string[] = [];
				if (w.emoji) methods.push("react with " + w.emoji + "✅");
				if (w.name)
					methods.push(
						"use the command " +
							commandText("rank @user " + w.name),
					);
				if (w.ms)
					methods.push(
						"use the command " +
							commandText("rank @user sub-" + w.ms / 60000),
					);
				const provides = w.provides
					? " This role also gives " +
						list(
							w.provides.map((id) => `<@&${id}>`),
							"and",
						) +
						" when given with quickrank."
					: "";
				return `- <@&${roleId}>: ${list(methods, "or")}.${provides}`;
			});
		const manager =
			config.managerRole && ctx.guilds.role(guild.id, config.managerRole)
				? " or users with the role <@&" + config.managerRole + ">"
				: "";
		return reply(
			raw(
				"Users with permission to manage roles" +
					manager +
					" are allowed to use quickrank\n" +
					lines.join("\n"),
			),
		);
	},
});

/** In the order /quickrank registers its subcommands. */
export const setupCommands = [
	listCommand,
	addNamed,
	addTime,
	addReaction,
	addProvides,
	removeRole,
	setRole,
];
