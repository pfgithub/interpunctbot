// The quickrank setup commands (`quickrank …`, /quickrank): names, times, emojis and
// provides for roles, the quickrank role, removing a role, and the list.

import { isPrototypeKey } from "../../../safekeys";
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
import { quickrankConfig, quickrankRoles, setQuickrankConfig } from "./storage";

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

const addNamed = command({
	name: "quickrank add named",
	docs: {
		path: "/help/quickrank/name",
		usage: "quickrank add named {Required|backtick surrounded name} {Required|@role}",
		description: "add a rank name to be used in the {Command|rank} command",
		examples: [],
	},
	args: {
		name: arg.backtick({ description: "The name for /rank" }),
		role: roleArg("Role to give"),
	},
	requires: manageBot,
	async run(ctx, { name, role }) {
		const guild = guildOf(ctx);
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
		const config = await quickrankConfig(guild.id);
		// eslint-disable-next-line local/no-proto-key-lookup -- nameAlias is null-prototype (Database.getQuickrank)
		if (config.nameAlias[key])
			return await docsError(ctx, "/errors/quickrank/name-already-used");
		config.nameAlias[key] = { name, role: role.id };
		await setQuickrankConfig(guild.id, config);
		return done("Done!");
	},
});

const addTime = command({
	name: "quickrank add time",
	slash: false,
	docs: {
		path: "/help/quickrank/time",
		usage: "quickrank add time {Required|< or >}{Required|{Duration|duration}} {Required|@role}",
		description:
			"add a rank time to be unsed in the {Command|rank} command",
		examples: [],
	},
	args: {
		compare: arg.oneOf({
			description: "< or >",
			values: { "<": "<", ">": ">" },
			noSpace: true,
		}),
		time: arg.duration({ description: "The time" }),
		role: roleArg("Role to give"),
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
		const refused = await cantGive(ctx, role.id);
		if (refused) return refused;
		const config = await quickrankConfig(guild.id);
		config.timeAlias.push({ ms: time, ltgt: compare, role: role.id });
		await setQuickrankConfig(guild.id, config);
		return done("Done!");
	},
});

const addReaction = command({
	name: "quickrank add reaction",
	docs: {
		path: "/help/quickrank/reaction",
		usage: "quickrank add reaction {Required|{Emoji|emoji}} {Required|@role}",
		description:
			"add a reaction to react to messages and click check with to rank people",
		examples: [],
	},
	args: {
		reaction: arg.emoji({ description: "An emoji from your server" }),
		role: roleArg("Role to give"),
	},
	requires: manageBot,
	async run(ctx, { reaction, role }) {
		const guild = guildOf(ctx);
		const refused = await cantGive(ctx, role.id);
		if (refused) return refused;
		const config = await quickrankConfig(guild.id);
		if (config.emojiAlias[reaction.id])
			return await docsError(ctx, "/errors/quickrank/emoji-already-used");
		config.emojiAlias[reaction.id] = { role: role.id };
		await setQuickrankConfig(guild.id, config);
		return done("Done!");
	},
});

const addProvides = command({
	name: "quickrank add provides",
	docs: {
		path: "/help/quickrank/provides",
		usage: "quickrank add provides {Required|@role 1} -> {Required|@role 2}",
		description: "when ranking users with role 1, also give them role 2.",
		examples: [],
	},
	args: {
		role1: arg.before("->", roleArg("Role"), {
			page: "/help/quickrank/provides",
		}),
		role2: roleArg("Role to give automatically when role1 is given"),
	},
	requires: manageBot,
	async run(ctx, { role1, role2 }) {
		const guild = guildOf(ctx);
		const refused =
			(await cantGive(ctx, role2.id, ["runner"])) ??
			(await cantGive(ctx, role1.id, ["bot"])) ??
			(await cantGive(ctx, role2.id, ["bot"]));
		if (refused) return refused;
		const config = await quickrankConfig(guild.id);
		const provides = (config.providesAlias[role1.id] ??= []);
		if (provides.some((p) => p.role === role2.id))
			return fail("already provides :x: bad.");
		provides.push({ role: role2.id });
		await setQuickrankConfig(guild.id, config);
		return done("done");
	},
});

const setRole = command({
	name: "quickrank set role",
	docs: {
		path: "/help/quickrank/role",
		usage: "quickrank set role {Required|role}",
		description:
			"set a role that allows members to quickrank even if they do not have permissions to manage roles. Keep in mind that this will allow people with this role to give people any of the roles configured in quickrank. If you don't want them giving away admin roles, make sure not to put those in quickrank.",
		examples: [],
	},
	args: { role: roleArg("Role of people who can bypass quickrank") },
	requires: manageBot,
	async run(ctx, { role }) {
		const guild = guildOf(ctx);
		const config = await quickrankConfig(guild.id);
		const given = [...quickrankRoles(config)];
		// whoever sets the role must be able to give every role it lets others give
		for (const id of given) {
			if (!ctx.guilds.role(guild.id, id)) continue;
			const can = canManageRole(ctx, id, "runner");
			if (can !== true) return await manageRoleError(ctx, "runner", can);
		}
		config.managerRole = role.id;
		await setQuickrankConfig(guild.id, config);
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
		usage: "quickrank remove role {Required|@role}",
		description:
			"Remove a role from quickrank entirely (reaction, named, time, provides)",
		examples: [],
	},
	args: { role: roleArg("Role to remove from quickrank") },
	requires: manageBot,
	async run(ctx, { role }) {
		const guild = guildOf(ctx);
		const config = await quickrankConfig(guild.id);
		let removed = 0;
		for (const [emoji, rule] of Object.entries(config.emojiAlias))
			if (rule.role === role.id) {
				delete config.emojiAlias[emoji];
				removed++;
			}
		for (const [name, rule] of Object.entries(config.nameAlias))
			if (rule.role === role.id) {
				delete config.nameAlias[name];
				removed++;
			}
		if (config.providesAlias[role.id]) {
			delete config.providesAlias[role.id];
			removed++;
		}
		const times = config.timeAlias.length;
		config.timeAlias = config.timeAlias.filter((t) => t.role !== role.id);
		removed += times - config.timeAlias.length;

		const shown = roleDisplay(ctx.guilds, guild.id, role.id);
		if (!removed) return fail(raw(`not ok:( not gone ${shown} ):`));
		await setQuickrankConfig(guild.id, config);
		return done(`ok. (gone ${shown}) (removed ${removed} roles.)`);
	},
});

/** "a, b, or c"; messages.ts's orlist and andlist, which name an empty list. */
const list = (items: readonly string[], joiner: "and" | "or") =>
	items.length ? humanList(items, joiner) : "*Empty list oops*";

const listCommand = command({
	name: "quickrank list",
	docs: {
		path: "/help/quickrank/list",
		usage: "quickrank list",
		description: "list all quickrank configuration.",
		examples: [],
	},
	args: {},
	requires: { guild: true },
	async run(ctx) {
		const guild = guildOf(ctx);
		const config = await quickrankConfig(guild.id);
		const isManager =
			!!config.managerRole && ctx.user.roles.includes(config.managerRole);
		if (!isManager) {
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
