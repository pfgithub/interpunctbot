// Declared requirements of a command, route or element, checked before it runs (and on
// every press of a component, against whoever pressed it and the guild as it is now).
//
// In this order: text only, fun, guild, the runner's permissions in the declared order,
// the bot's. Permissions come from our own guild state with the member's roles:
// guild-wide, except `manage_messages_here`, checked in the channel; the bot's are its permissions in the channel (or the channel argument, or
// guild-wide).

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { ownGet } from "../../lib/safekeys";
import type { Ctx, GuildLookup } from "./context";
import type { Command } from "./command";
import { slashMention } from "./markup";
import { Text, escapeNoPings, md, raw, toText } from "./message";
import { beforeCommand, code, refOf } from "./naming";

export type RunnerPerm =
	| "manage_server" // Manage Server (or Administrator)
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

/**
 * Requirements that include a server: a command, route or element declared with them gets
 * a GuildCtx. For a shared requirement, or an element or route whose type arguments are
 * written out: `element<State, Msg, InServer>({ requires: { guild: true, … } })`.
 */
export type InServer = Requires & { guild: true };

const BOT_BITS: { [key in BotPerm]: [bigint, string] } = {
	manage_channels: [P.ManageChannels, "Manage Channels"],
	manage_emoji: [P.ManageGuildExpressions, "Manage Expressions"],
	manage_messages: [P.ManageMessages, "Manage Messages"],
	ban_members: [P.BanMembers, "Ban Members"],
};

/** What a denial says the member tried: "use </purge:…>", "change the prefix" */
type Action = string | Text;

/**
 * undefined if allowed; otherwise what to tell the user (plans/ux-style.md E1-E3): what is
 * missing, where, and for what. `args` are the parsed arguments, for `bot.in`. `command`
 * names the command in the text ("to use </purge:…>"); `action` says it in words instead;
 * with neither, "to do that".
 */
export async function checkRequires(
	req: Requires,
	ctx: Ctx,
	opts: {
		ownerIds: readonly string[];
		args?: { [name: string]: unknown };
		command?: Command;
		action?: Action;
	},
): Promise<Text | undefined> {
	const action = async (): Promise<Text> =>
		toText(
			opts.action ??
				(opts.command
					? md`use ${await refOf(ctx, opts.command)}`
					: "do that"),
		);
	const guild = ctx.guild;
	if (req.textOnly && ctx.surface !== "text") {
		const name = opts.command?.textNames[0];
		if (name === undefined)
			return raw("This only works as a text command.");
		const prefix = guild ? await guild.settings.getPrefix() : "";
		return md`This only works as a text command. Type ${code(beforeCommand(prefix) + name)} instead.`;
	}
	if (req.fun && guild && !(await guild.settings.getFunEnabled()))
		return md`Fun commands and games are turned off on this server. A server admin can turn them on in ${slashMention("settings")} → General.`;
	const serverOnly = async () =>
		md`You can only ${await action()} in a server, not in DMs.`;
	if (req.guild && !guild) return await serverOnly();

	for (const perm of req.runner ?? []) {
		if (perm === "bot_owner") {
			if (!opts.ownerIds.includes(ctx.user.id))
				return md`Only the bot's owner can ${await action()}.`;
			continue;
		}
		if (!guild) return await serverOnly();
		const denied = await runnerDenial(perm, ctx, guild, action);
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
		if (!guild) return await serverOnly();
		const guildWide = "guildWide" in bot;
		const have = guildWide
			? botGuildPermissions(ctx.guilds, guild.id)
			: ctx.guilds.botPermissionsFor(channelId ?? ctx.channelId);
		const [bit, name] = BOT_BITS[perm];
		// unknown: let Discord decide
		if (have === undefined || (have & bit) === bit) continue;
		const where = guildWide
			? raw("in this server")
			: channelId === undefined
				? raw("in this channel")
				: md`in ${raw(`<#${channelId}>`)}`;
		const fix = guildWide
			? "Give it to my role in Server Settings → Roles, then try again."
			: "Give it to my role in the channel's permissions, then try again.";
		return md`I need the **${name}** permission ${where} to ${await action()}. ${fix}`;
	}
	return undefined;
}

/**
 * What `req` refuses the ctx, in the same words as a command's `requires`: for a handler
 * that checks a requirement only sometimes (quickrank list: the quickrank role also
 * allows it). `action` says what the member tried ("change the prefix"). Not for
 * `bot_owner` (refused here) or `bot.in` (needs the arguments).
 */
export function denial(
	ctx: Ctx,
	req: Requires,
	action?: Action,
): Promise<Text | undefined> {
	return checkRequires(req, ctx, {
		ownerIds: [],
		...(action !== undefined && { action }),
	});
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
	action: () => Promise<Text>,
): Promise<Text | undefined> {
	const { id, roles } = ctx.user;
	const has = (bits: bigint | undefined, bit: bigint) =>
		bits !== undefined && (bits & bit) === bit;
	const guildWide = ctx.guilds.guildPermissions(guild.id, id, roles);
	const need = async (name: string, here = false) =>
		md`You need the **${name}** permission${raw(here ? " in this channel" : "")} to ${await action()}.`;
	switch (perm) {
		case "manage_server": {
			if (has(guildWide, P.ManageGuild)) return undefined;
			// The bot manager role is gone: someone who had it is told why it stopped working.
			const { role } = await guild.settings.getManageBotRole();
			if (!role || !roles.includes(role))
				return await need("Manage Server");
			const named = roleDisplay(ctx.guilds, guild.id, role);
			return md`You need the **Manage Server** permission to ${await action()}. The ${raw(named)} role doesn't count anymore, because I no longer have a bot manager role. A server admin can give Manage Server to a role in Server Settings → Roles.`;
		}
		case "manage_messages":
			return has(guildWide, P.ManageMessages)
				? undefined
				: await need("Manage Messages");
		case "manage_channels":
			return has(guildWide, P.ManageChannels)
				? undefined
				: await need("Manage Channels");
		case "manage_emoji":
			return has(guildWide, P.ManageGuildExpressions)
				? undefined
				: await need("Manage Expressions");
		case "ban_members":
			return has(guildWide, P.BanMembers)
				? undefined
				: await need("Ban Members");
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
				: await need("Manage Messages", true);
	}
}

/** A role in a message: `@name` if it's mentionable or the bot may mention everyone, else `<@&id>`. */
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
		? escapeNoPings("@" + role.name)
		: `<@&${role.id}>`;
}
