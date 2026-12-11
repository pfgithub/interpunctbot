// Declared requirements of a command, route or element, checked before it runs (and on
// every press of a component, against whoever pressed it and the guild as it is now).
//
// The checks and their texts are the old router's (NewRouter.ts globalCommand, Info.ts
// theirPerm/ourPerm), in its order: text only, fun, guild, the runner's permissions in the
// declared order, the bot's. Permissions come from our own guild state with the member's
// roles: guild-wide like Info.authorGuildPerms, except `manage_messages_here`, checked in
// the channel; the bot's are its permissions in the channel (or the channel argument, or
// guild-wide).

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { ownGet } from "../../safekeys";
import type { Ctx, GuildLookup } from "./context";
import { Text, escapeLikeOldRouter, md, raw } from "./message";

export type RunnerPerm =
	| "manage_bot" // Manage Server, or the role set with `set manage bot role`
	| "manage_channels"
	| "manage_emoji"
	| "manage_messages" // Manage Messages in the server (for commands that act on all channels)
	| "manage_messages_here" // Manage Messages in this channel
	| "ban_members"
	| "bot_owner";
export type BotPerm =
	"manage_channels" | "manage_emoji" | "manage_messages" | "ban_members";

export type Requires = {
	/** not in DMs */
	guild?: true;
	/** the guild hasn't turned fun off */
	fun?: true;
	runner?: readonly RunnerPerm[];
	/**
	 * the bot's permissions here, in the channel given as the argument `in`, or in the
	 * server (`guildWide`: for commands whose effects reach every channel)
	 */
	bot?:
		| readonly BotPerm[]
		| { in: string; perms: readonly BotPerm[] }
		| { guildWide: true; perms: readonly BotPerm[] };
	/** not as a slash command */
	textOnly?: true;
};

const BOT_BITS: { [key in BotPerm]: [bigint, string] } = {
	manage_channels: [P.ManageChannels, "Manage Channels"],
	manage_emoji: [P.ManageGuildExpressions, "Manage Emojis"],
	manage_messages: [P.ManageMessages, "Manage Messages"],
	ban_members: [P.BanMembers, "Ban Members"],
};

const NOT_IN_PM = raw("This command cannot be used in a PM");

/**
 * undefined if allowed; otherwise what to tell the user. `args` are the parsed arguments,
 * for `bot.in`.
 */
export async function checkRequires(
	req: Requires,
	ctx: Ctx,
	opts: { ownerIds: readonly string[]; args?: { [name: string]: unknown } },
): Promise<Text | undefined> {
	if (req.textOnly && ctx.surface !== "text")
		return raw("This command cannot be used as a slash command :(");
	const guild = ctx.guild;
	if (req.fun && guild && !(await guild.settings.getFunEnabled()))
		return raw("Fun is not allowed on this server.");
	if (req.guild && !guild) return NOT_IN_PM;

	for (const perm of req.runner ?? []) {
		if (perm === "bot_owner") {
			if (!opts.ownerIds.includes(ctx.user.id))
				return raw(
					"This command can only be used by the hoster of interpunct bot (@pfg#4865)",
				);
			continue;
		}
		if (!guild) return NOT_IN_PM;
		const denied = await runnerDenial(perm, ctx, guild);
		if (denied) return denied;
	}

	const bot = req.bot ?? [];
	const [perms, channelId] =
		"in" in bot
			? [bot.perms, channelArg(opts.args, bot.in)]
			: "perms" in bot
				? [bot.perms]
				: [bot];
	for (const perm of perms) {
		if (!guild) return NOT_IN_PM;
		const have =
			"guildWide" in bot
				? botGuildPermissions(ctx.guilds, guild.id)
				: ctx.guilds.botPermissionsFor(channelId ?? ctx.channelId);
		const [bit, name] = BOT_BITS[perm];
		// unknown: let Discord decide, as Info.myPerms did
		if (have === undefined || (have & bit) === bit) continue;
		const me = `<@${ctx.guilds.botUserId ?? ""}>`;
		return channelId === undefined
			? raw(`${me} needs permisison to \`${name}\` to use this command.`)
			: raw(
					`${me} needs permission to \`${name}\` in <#${channelId}> to use this command.`,
				);
	}
	return undefined;
}

/**
 * What `req` refuses the ctx, in the same words as a command's `requires`: for a handler
 * that checks a requirement only sometimes (quickrank list: the quickrank role also
 * allows it). Not for `bot_owner` (refused here) or `bot.in` (needs the arguments).
 */
export function denial(ctx: Ctx, req: Requires): Promise<Text | undefined> {
	return checkRequires(req, ctx, { ownerIds: [] });
}

function botGuildPermissions(
	guilds: GuildLookup,
	guildId: string,
): bigint | undefined {
	const botId = guilds.botUserId;
	const roles = guilds.botRoles(guildId);
	return botId === undefined || roles === undefined
		? undefined
		: guilds.guildPermissions(guildId, botId, roles);
}

function channelArg(
	args: { [name: string]: unknown } | undefined,
	name: string,
): string {
	const value = args && (ownGet(args, name) as { id?: unknown } | undefined);
	if (typeof value?.id !== "string")
		throw new Error(`requires.bot.in: no channel argument "${name}"`);
	return value.id;
}

async function runnerDenial(
	perm: Exclude<RunnerPerm, "bot_owner">,
	ctx: Ctx,
	guild: NonNullable<Ctx["guild"]>,
): Promise<Text | undefined> {
	const { id, roles } = ctx.user;
	const has = (bits: bigint | undefined, bit: bigint) =>
		bits !== undefined && (bits & bit) === bit;
	const guildWide = ctx.guilds.guildPermissions(guild.id, id, roles);
	const need = (name: string) =>
		raw(`You need permisison to \`${name}\` to use this command`);
	switch (perm) {
		case "manage_bot": {
			if (has(guildWide, P.ManageGuild)) return undefined;
			const { role } = await guild.settings.getManageBotRole();
			if (role && roles.includes(role)) return undefined;
			const named = role ? roleDisplay(ctx.guilds, guild.id, role) : "";
			return md`You need permisison to \`Manage Server\`${raw(named && " or the role " + named)} to use this command`;
		}
		case "manage_messages":
			return has(guildWide, P.ManageMessages)
				? undefined
				: need("Manage Messages");
		case "manage_channels":
			return has(guildWide, P.ManageChannels)
				? undefined
				: need("Manage Channels");
		case "manage_emoji":
			return has(guildWide, P.ManageGuildExpressions)
				? undefined
				: need("Manage Emojis");
		case "ban_members":
			return has(guildWide, P.BanMembers)
				? undefined
				: need("Ban Members");
		case "manage_messages_here":
			return has(
				ctx.guild &&
					ctx.guilds.permissionsFor(
						ctx.guild.id,
						ctx.channelId,
						id,
						roles,
					),
				P.ManageMessages,
			)
				? undefined
				: need("Manage Messages");
	}
}

/** A role in a message, as messages.role(): `@name` if it's mentionable or the bot may mention everyone, else `<@&id>`. */
export function roleDisplay(
	guilds: GuildLookup,
	guildId: string,
	roleId: string,
): string {
	const role = guilds.role(guildId, roleId);
	if (!role) return "";
	const botPerms = botGuildPermissions(guilds, guildId);
	const canMentionEveryone =
		botPerms !== undefined &&
		(botPerms & P.MentionEveryone) === P.MentionEveryone;
	return role.mentionable || canMentionEveryone
		? escapeLikeOldRouter("@" + role.name)
		: `<@&${role.id}>`;
}
