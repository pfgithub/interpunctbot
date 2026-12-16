// Declared requirements of a command, route or element, checked before it runs (and on
// every press of a component, against whoever pressed it and the guild as it is now).
//
// In this order: text only, fun, guild, the runner's permissions in the declared order,
// the bot's. Permissions come from our own guild state with the member's roles:
// guild-wide, except `manage_messages_here`, checked in the channel; the bot's are its permissions in the channel (or the channel argument, or
// guild-wide).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { hasPermissions } from "../../lib/permissions";
import { ownGet } from "../../lib/safekeys";
import type { ChannelId } from "../../lib/snowflake";
import type { Ctx } from "./context";
import type { Command } from "./command";
import { slashMention, Text, markup, raw, toText } from "./markup";
import { roleDisplay } from "./role-display";
import { callOf, code, typedCommand } from "./naming";

export type RunnerPerm =
	| "manage_server" // Manage Server (or Administrator)
	| "manage_channels"
	| "manage_roles"
	| "manage_emoji"
	| "manage_messages" // Manage Messages in the server (for commands that act on all channels)
	| "manage_messages_here" // Manage Messages in this channel
	| "ban_members"
	| "bot_owner";
export type BotPerm =
	| "manage_channels"
	| "manage_emoji"
	| "manage_messages"
	| "ban_members"
	| "add_reactions"
	| "use_external_emojis";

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

/** The most common requirement: in a server, and the runner can Manage Server. */
export const manageServer: InServer = Object.freeze({
	guild: true,
	runner: Object.freeze(["manage_server"] as const),
});

/** The server's fun setting on (always in DMs): fun commands and games. */
export const funOn: Requires = Object.freeze({ fun: true });

/** Each permission's bit and its name as Discord shows it, for denials and help pages. */
const PERMISSIONS: {
	[key in Exclude<RunnerPerm, "bot_owner"> | BotPerm]: {
		bit: bigint;
		name: string;
		/** checked in the channel, not the server */
		inChannel?: true;
	};
} = {
	manage_server: { bit: P.ManageGuild, name: "Manage Server" },
	manage_channels: { bit: P.ManageChannels, name: "Manage Channels" },
	manage_roles: { bit: P.ManageRoles, name: "Manage Roles" },
	manage_emoji: { bit: P.ManageGuildExpressions, name: "Manage Expressions" },
	manage_messages: { bit: P.ManageMessages, name: "Manage Messages" },
	manage_messages_here: {
		bit: P.ManageMessages,
		name: "Manage Messages",
		inChannel: true,
	},
	ban_members: { bit: P.BanMembers, name: "Ban Members" },
	add_reactions: { bit: P.AddReactions, name: "Add Reactions" },
	use_external_emojis: {
		bit: P.UseExternalEmojis,
		name: "Use External Emojis",
	},
};

/** A runner or bot permission's bit (Discord's permission flag). */
export function permissionBit(
	perm: Exclude<RunnerPerm, "bot_owner"> | BotPerm,
): bigint {
	return PERMISSIONS[perm].bit;
}

/** What a command's help page says it needs: the runner's permissions, then the bot's. */
export function requirementsInWords(req: Requires): string[] {
	const words: string[] = [];
	for (const perm of req.runner ?? []) {
		if (perm === "bot_owner") {
			words.push("Bot owner only.");
			continue;
		}
		const { name, inChannel } = PERMISSIONS[perm];
		words.push(`You need ${name}${inChannel ? " in the channel" : ""}.`);
	}
	const bot = req.bot ?? [];
	for (const perm of "perms" in bot ? bot.perms : bot)
		words.push(`inter·punct needs ${PERMISSIONS[perm].name}.`);
	return words;
}

/** What a denial says the member tried: "use </purge:…>", "change the prefix" */
type Action = string | Text;

/**
 * undefined if allowed; otherwise what to tell the user (plans/ux-style.md rule 11): what is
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
					? markup`use ${await callOf(ctx, opts.command)}`
					: "do that"),
		);
	const guild = ctx.guild;
	if (req.textOnly && ctx.surface !== "text")
		return await textOnlyDenial(ctx, opts.command);
	if (req.fun && guild && !(await guild.settings.loadFunEnabled()))
		return markup`Fun commands and games are turned off on this server. A server admin can turn them on in ${slashMention("settings")} → General.`;
	const serverOnly = async () =>
		markup`You can only ${await action()} in a server, not in DMs.`;
	if (req.guild && !guild) return await serverOnly();

	for (const perm of req.runner ?? []) {
		if (perm === "bot_owner") {
			if (!opts.ownerIds.includes(ctx.user.id))
				return markup`Only the bot's owner can ${await action()}.`;
			continue;
		}
		if (!guild) return await serverOnly();
		const denied = await runnerDenial(perm, ctx, guild, action);
		if (denied) return denied;
	}

	return await botDenial(req.bot ?? [], ctx, opts.args, action, serverOnly);
}

/** What a text-only command says on another surface: the text form to type instead. */
async function textOnlyDenial(
	ctx: Ctx,
	command: Command | undefined,
): Promise<Text> {
	const name = command?.textNames[0];
	if (name === undefined) return raw("This only works as a text command.");
	const prefix = ctx.guild ? await ctx.guild.settings.loadPrefix() : "";
	return markup`This only works as a text command. Type ${code(typedCommand(prefix, name))} instead.`;
}

/**
 * The first of the bot's permissions it lacks (in the channel, the channel argument
 * `bot.in`, or the server), and how to give it; undefined when it has them or Discord
 * hasn't said.
 */
async function botDenial(
	bot: NonNullable<Requires["bot"]>,
	ctx: Ctx,
	args: { [name: string]: unknown } | undefined,
	action: () => Promise<Text>,
	serverOnly: () => Promise<Text>,
): Promise<Text | undefined> {
	const { perms, where } = botNeeds(bot, args);
	if (!perms.length) return undefined;
	const guild = ctx.guild;
	if (!guild) return await serverOnly();
	const have =
		where === "server"
			? ctx.guilds.botGuildPermissions(guild.id)
			: ctx.guilds.botPermissionsFor(
					where === "here" ? ctx.channelId : where,
				);
	// unknown: let Discord decide
	if (have === undefined) return undefined;
	const missing = perms.find((perm) => {
		const { bit } = PERMISSIONS[perm];
		return (have & bit) !== bit;
	});
	if (missing === undefined) return undefined;
	const { name } = PERMISSIONS[missing];
	let place: Text;
	let fix: string;
	switch (where) {
		case "server":
			place = raw("in this server");
			fix =
				"Give it to my role in Server Settings → Roles, then try again.";
			break;
		case "here":
			place = raw("in this channel");
			fix =
				"Give it to my role in the channel's permissions, then try again.";
			break;
		default:
			place = markup`in ${raw(`<#${where}>`)}`;
			fix =
				"Give it to my role in the channel's permissions, then try again.";
	}
	return markup`I need the **${name}** permission ${place} to ${await action()}. ${fix}`;
}

/** The permissions `bot` asks for and where: the server, this channel, or a channel argument's. */
function botNeeds(
	bot: NonNullable<Requires["bot"]>,
	args: { [name: string]: unknown } | undefined,
): { perms: readonly BotPerm[]; where: "server" | "here" | ChannelId } {
	if ("in" in bot)
		return { perms: bot.perms, where: channelArg(args, bot.in) };
	if ("guildWide" in bot) return { perms: bot.perms, where: "server" };
	return { perms: bot, where: "here" };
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

function channelArg(
	args: { [name: string]: unknown } | undefined,
	name: string,
): ChannelId {
	const value = args && (ownGet(args, name) as { id?: unknown } | undefined);
	if (typeof value?.id !== "string")
		throw new Error(`requires.bot.in: no channel argument "${name}"`);
	// a channel argument's id (args/entities.ts ChannelArg)
	return value.id as ChannelId;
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
	const { bit, name, inChannel } = PERMISSIONS[perm];
	const have = inChannel
		? ctx.guilds.permissionsFor(guild.id, ctx.channelId, id, roles)
		: ctx.guilds.guildPermissions(guild.id, id, roles);
	if (has(have, bit)) return undefined;
	const need = async () =>
		markup`You need the **${name}** permission${raw(inChannel ? " in this channel" : "")} to ${await action()}.`;
	if (perm !== "manage_server") return await need();
	// a member with the stored bot manager role, which doesn't count, is told why
	const role = await guild.settings.loadManageBotRole();
	if (!role || !roles.includes(role)) return await need();
	const named = roleDisplay(ctx.guilds, guild.id, role);
	return markup`You need the **Manage Server** permission to ${await action()}. The ${raw(named)} role doesn't count anymore, because I no longer have a bot manager role. A server admin can give Manage Server to a role in Server Settings → Roles.`;
}

/**
 * Why the bot can't post a feature's messages in `channelId` (a server's text channel it can
 * send in), as a sentence without its full stop for a card or a warning; undefined if it
 * can. The bot's permissions come from guild state; unknown ones count as allowed.
 */
export function cantPostIn(
	ctx: Pick<Ctx, "guilds" | "guild">,
	channelId: ChannelId,
): string | undefined {
	const c = ctx.guilds.channel(channelId);
	if (!c || c.guildId !== ctx.guild?.id)
		return "That channel is gone: choose another channel";
	if (c.type !== ChannelType.GuildText)
		return `<#${channelId}> isn't a text channel: choose another channel`;
	const perms = ctx.guilds.botPermissionsFor(channelId);
	if (hasPermissions(perms, P.ViewChannel) === false)
		return `I can't see <#${channelId}>: give me **View Channel** and **Send Messages** there, or choose another channel`;
	if (hasPermissions(perms, P.SendMessages) === false)
		return `I can't send messages in <#${channelId}>: give me **Send Messages** there, or choose another channel`;
	return undefined;
}

/**
 * Why the ctx's user may not have the bot post in `channelId`: they can't see it or send
 * messages there themselves (a panel would post for them where they can't), as a sentence
 * without its full stop; undefined if they can. Unknown permissions count as allowed.
 */
export function presserCantPostIn(
	ctx: Pick<Ctx, "guilds" | "guild" | "user">,
	channelId: ChannelId,
): string | undefined {
	const guild = ctx.guild;
	if (!guild) return undefined;
	const perms = ctx.guilds.permissionsFor(
		guild.id,
		channelId,
		ctx.user.id,
		ctx.user.roles,
	);
	if (hasPermissions(perms, P.ViewChannel | P.SendMessages) === false)
		return `You can't send messages in <#${channelId}>, so I won't post there for you: choose another channel`;
	return undefined;
}

/**
 * Why the ctx's user may not have the bot change `channelId`'s permissions: they can't see
 * it or manage its permissions themselves, as a sentence without its full stop; undefined
 * if they can. Unknown permissions count as allowed.
 */
export function presserCantManage(
	ctx: Pick<Ctx, "guilds" | "guild" | "user">,
	channelId: ChannelId,
): string | undefined {
	const guild = ctx.guild;
	if (!guild) return undefined;
	const perms = ctx.guilds.permissionsFor(
		guild.id,
		channelId,
		ctx.user.id,
		ctx.user.roles,
	);
	// Manage Roles in a channel is its Manage Permissions
	if (hasPermissions(perms, P.ViewChannel | P.ManageRoles) === false)
		return `You can't see <#${channelId}> or manage its permissions, so I won't change them for you`;
	return undefined;
}

/**
 * The runner's permissions in `channelId`, its overwrites applied: what a command checks
 * itself for a channel it was given (a requirement on the command checks the server or the
 * channel it runs in). Undefined outside a server, for a channel of another server, or
 * while Discord hasn't said.
 */
export function runnerPermissionsIn(
	ctx: Ctx,
	channelId: ChannelId,
): bigint | undefined {
	if (!ctx.guild) return undefined;
	return ctx.guilds.permissionsFor(
		ctx.guild.id,
		channelId,
		ctx.user.id,
		ctx.user.roles,
	);
}

/** Whether the runner has every one of `perms` in `channelId`; not knowing counts as no. */
export function runnerHasIn(
	ctx: Ctx,
	channelId: ChannelId,
	perms: bigint,
): boolean {
	return hasPermissions(runnerPermissionsIn(ctx, channelId), perms) === true;
}
