// Declared requirements of a command, route or element, checked before it runs (and on
// every press of a component, against whoever pressed it and the guild as it is now).
//
// In this order: fun, guild, the runner's permissions in the declared order,
// the bot's. Permissions come from our own guild state with the member's roles:
// guild-wide, except `manage_messages_here`, checked in the channel; the bot's are its permissions in the channel (or the channel argument, or
// guild-wide).

import { ChannelType, PermissionFlagsBits as P } from "discord-api-types/v10";
import { hasPermissions } from "../../lib/permissions";
import { ownGet } from "../../lib/safekeys";
import type { ChannelId } from "../../lib/snowflake";
import type { Ctx } from "./context";
import type { Command } from "./command";
import { channelMention, slashMention, Text } from "./markup";
import type { Catalog, PlainLike } from "./i18n";
import { roleText } from "./role-display";
import { callOf, code, loadCommandPrefix, typedCommand } from "./naming";
import { DEFAULT_PREFIX } from "../../db/guild-row";
import { textOf, Plain } from "./i18n";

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
	/** a text command with no slash form (`slash: false`; command() checks), for its help page */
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

/** Each permission's bit (its name, as Discord shows it, is in the catalog). */
const PERMISSIONS: {
	[key in Exclude<RunnerPerm, "bot_owner"> | BotPerm]: {
		bit: bigint;
		/** checked in the channel, not the server */
		inChannel?: true;
	};
} = {
	manage_server: { bit: P.ManageGuild },
	manage_channels: { bit: P.ManageChannels },
	manage_roles: { bit: P.ManageRoles },
	manage_emoji: { bit: P.ManageGuildExpressions },
	manage_messages: { bit: P.ManageMessages },
	manage_messages_here: { bit: P.ManageMessages, inChannel: true },
	ban_members: { bit: P.BanMembers },
	use_external_emojis: { bit: P.UseExternalEmojis },
};

/** A permission's name as Discord shows it, in `t`'s locale. */
function permissionName(
	t: Catalog,
	perm: Exclude<RunnerPerm, "bot_owner"> | BotPerm,
): Plain {
	return t.framework.requires.permissions[perm];
}

/** A runner or bot permission's bit (Discord's permission flag). */
export function permissionBit(
	perm: Exclude<RunnerPerm, "bot_owner"> | BotPerm,
): bigint {
	return PERMISSIONS[perm].bit;
}

/** What a command's help page says it needs: the runner's permissions, then the bot's. */
export function requirementsInWords(req: Requires, t: Catalog): Plain[] {
	const words = t.framework.requires.words;
	const list = (perms: Plain[]) => t.framework.format.list(perms, "and");
	const out: Plain[] = [];
	const runner = req.runner ?? [];
	if (runner.includes("bot_owner")) out.push(words.botOwner);
	const theirs = runner.filter((p) => p !== "bot_owner");
	// one sentence for the server's permissions, one for the channel's
	const server = theirs.filter((p) => !PERMISSIONS[p].inChannel);
	const channel = theirs.filter((p) => PERMISSIONS[p].inChannel);
	if (server.length)
		out.push(words.youNeed(list(server.map((p) => permissionName(t, p)))));
	if (channel.length)
		out.push(
			words.youNeedInChannel(
				list(channel.map((p) => permissionName(t, p))),
			),
		);
	const bot = req.bot ?? [];
	const ours = "perms" in bot ? bot.perms : bot;
	if (ours.length)
		out.push(words.botNeeds(list(ours.map((p) => permissionName(t, p)))));
	return out;
}

/** What a denial says the member tried: "use </purge:…>", "change the prefix" */
type Action = PlainLike | Text;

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
	const t = ctx.t.framework.requires;
	const action = async (): Promise<Text> =>
		textOf(
			opts.action ??
				(opts.command
					? t.use(await usedAs(ctx, opts.command))
					: t.doThat),
		);
	const guild = ctx.guild;
	// a text-only command has no slash form (command() checks), so only text runs it
	if (req.textOnly && ctx.surface !== "text")
		throw new Error("a text-only requirement checked on " + ctx.surface);
	if (req.fun && guild && !(await guild.settings.loadFunEnabled()))
		return t.funOff(slashMention("settings"));
	const serverOnly = async () => t.serverOnly(await action());
	if (req.guild && !guild) return await serverOnly();

	for (const perm of req.runner ?? []) {
		if (perm === "bot_owner") {
			if (!opts.ownerIds.includes(ctx.user.id))
				return t.ownerOnly(await action());
			continue;
		}
		if (!guild) return await serverOnly();
		if (runnerHas(perm, ctx, guild)) continue;
		return (
			(await retiredRoleDenial(req, ctx, guild, action)) ??
			(await runnerDenial(perm, ctx, action))
		);
	}

	return await botDenial(req.bot ?? [], ctx, opts.args, action, serverOnly);
}

/**
 * The command as the member used it: on a text command, as they typed it (`ip!purge`, with
 * the server's prefix, or the default one in DMs); elsewhere as replies name it (callOf).
 */
async function usedAs(ctx: Ctx, cmd: Command): Promise<Text> {
	const typed = ctx.textMessage?.typedName ?? cmd.textNames[0];
	if (ctx.surface !== "text" || typed === undefined)
		return await callOf(ctx, cmd);
	const prefix = ctx.guild ? await loadCommandPrefix(ctx) : DEFAULT_PREFIX;
	return code(typedCommand(prefix, typed));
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
	const t = ctx.t.framework.requires;
	const name = permissionName(ctx.t, missing);
	switch (where) {
		case "server":
			return t.botNeedsInServer(name, await action());
		case "here":
			return t.botNeedsHere(name, await action());
		default:
			return t.botNeedsIn(name, channelMention(where), await action());
	}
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

/** Whether the ctx's member has `perm` (in the channel, for `inChannel` ones); unknown is no. */
function runnerHas(
	perm: Exclude<RunnerPerm, "bot_owner">,
	ctx: Ctx,
	guild: NonNullable<Ctx["guild"]>,
): boolean {
	const { id, roles } = ctx.user;
	const { bit, inChannel } = PERMISSIONS[perm];
	const have = inChannel
		? ctx.guilds.permissionsFor(guild.id, ctx.channelId, id, roles)
		: ctx.guilds.guildPermissions(guild.id, id, roles);
	return have !== undefined && (have & bit) === bit;
}

async function runnerDenial(
	perm: Exclude<RunnerPerm, "bot_owner">,
	ctx: Ctx,
	action: () => Promise<Text>,
): Promise<Text> {
	const t = ctx.t.framework.requires;
	const name = permissionName(ctx.t, perm);
	return PERMISSIONS[perm].inChannel
		? t.youNeedHere(name, await action())
		: t.youNeed(name, await action());
}

/**
 * For a member with the server's stored bot manager role, refused something that needs
 * Manage Server: the role used to stand in for Manage Server and no longer does, so they are
 * told so, with every permission of `req` they lack. undefined for anyone else.
 */
async function retiredRoleDenial(
	req: Requires,
	ctx: Ctx,
	guild: NonNullable<Ctx["guild"]>,
	action: () => Promise<Text>,
): Promise<Text | undefined> {
	const theirs = (req.runner ?? []).filter((p) => p !== "bot_owner");
	if (!theirs.includes("manage_server")) return undefined;
	if (runnerHas("manage_server", ctx, guild)) return undefined;
	const role = await guild.settings.loadManageBotRole();
	if (!role || !ctx.user.roles.includes(role)) return undefined;
	const t = ctx.t.framework.requires;
	const missing = theirs
		.filter((p) => !runnerHas(p, ctx, guild))
		.map((p) => t.permissionBold(permissionName(ctx.t, p)));
	return t.botManagerRole(
		roleText(ctx.guilds, guild.id, role),
		ctx.t.framework.format.listText(missing, "and"),
		await action(),
	);
}

/**
 * Why the bot can't post a feature's messages in `channelId` (a server's text or announcement
 * channel it can send in), as a sentence without its full stop (format.sentence ends it) for a card or a
 * warning; undefined if it can. The bot's permissions come from guild state; unknown ones count as allowed.
 */
export function cantPostIn(
	ctx: Pick<Ctx, "guilds" | "guild" | "t">,
	channelId: ChannelId,
): Text | undefined {
	const t = ctx.t.framework.requires;
	const channel = channelMention(channelId);
	const c = ctx.guilds.channel(channelId);
	if (!c || c.guildId !== ctx.guild?.id) return t.channelGone;
	if (
		c.type !== ChannelType.GuildText &&
		c.type !== ChannelType.GuildAnnouncement
	)
		return t.notTextChannel(channel);
	const perms = ctx.guilds.botPermissionsFor(channelId);
	if (hasPermissions(perms, P.ViewChannel) === false)
		return t.cantSee(channel);
	if (hasPermissions(perms, P.SendMessages) === false)
		return t.cantSend(channel);
	return undefined;
}

/**
 * Why the ctx's user may not have the bot post in `channelId`: they can't see it or send
 * messages there themselves (a panel would post for them where they can't), as a sentence
 * without its full stop; undefined if they can. Unknown permissions count as allowed.
 */
export function presserCantPostIn(
	ctx: Pick<Ctx, "guilds" | "guild" | "user" | "t">,
	channelId: ChannelId,
): Text | undefined {
	const guild = ctx.guild;
	if (!guild) return undefined;
	const perms = ctx.guilds.permissionsFor(
		guild.id,
		channelId,
		ctx.user.id,
		ctx.user.roles,
	);
	if (hasPermissions(perms, P.ViewChannel | P.SendMessages) === false)
		return ctx.t.framework.requires.youCantSend(channelMention(channelId));
	return undefined;
}

/**
 * Why the ctx's user may not have the bot change `channelId`'s permissions: they can't see
 * it or manage its permissions themselves, as a sentence without its full stop; undefined
 * if they can. Unknown permissions count as allowed.
 */
export function presserCantManage(
	ctx: Pick<Ctx, "guilds" | "guild" | "user" | "t">,
	channelId: ChannelId,
): Text | undefined {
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
		return ctx.t.framework.requires.youCantManage(
			channelMention(channelId),
		);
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
