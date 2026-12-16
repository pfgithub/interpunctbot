// Arguments that name something on Discord: a channel, a user, one of the server's emojis,
// an attached file, or a message by its link.

import { localize, userPlain, type Catalog } from "../i18n";
import * as d from "discord-api-types/v10";
import type { Ctx, FetchedMessage } from "../context";
import { MAX_AUTOCOMPLETE_CHOICES } from "../limits";
import { ownGet } from "../../../lib/safekeys";
import type {
	ChannelId,
	GuildId,
	MessageId,
	UserId,
} from "../../../lib/snowflake";
import {
	ArgError,
	firstAndRest,
	ID_FIRST,
	notFound,
	slashString,
	stringOption,
	WORD,
	type Arg,
	type ArgDescription,
	type ArgScope,
} from "./core";
import { plainField } from "../wire-text";

const THREAD_TYPES: readonly number[] = [
	d.ChannelType.AnnouncementThread,
	d.ChannelType.PublicThread,
	d.ChannelType.PrivateThread,
];

// the ids are of their kind (src/lib/snowflake.ts): a parsed argument is where they enter
export type ChannelArg = {
	id: ChannelId;
	type: d.ChannelType;
	name: string | undefined;
};
export type EmojiArg = { id: string };

export type UserArg = { id: UserId };

export function channel(opts: {
	description: ArgDescription;
	/** allowed channel types (default: any channel that isn't a thread) */
	types?: readonly d.ChannelType[];
}): Arg<ChannelArg> {
	const allowed = (type: d.ChannelType) =>
		opts.types ? opts.types.includes(type) : !THREAD_TYPES.includes(type);
	const wrongType = new ArgError((t) => t.framework.args.channelKind, {
		page: "/arg/channel/not-found",
	});
	return {
		kind: "channel",
		description: opts.description,
		inGuild: true,
		option: (t) => ({
			type: d.ApplicationCommandOptionType.Channel,
			...plainField("description", localize(opts.description, t)),
			required: true,
			channel_types: opts.types ? [...opts.types] : undefined,
		}),
		fromSlash(value, resolved) {
			const id = value?.value;
			const c =
				typeof id === "string" ? resolved?.channels?.[id] : undefined;
			if (!c) return notFound("channel");
			if (!allowed(c.type)) return wrongType;
			return {
				id: c.id as ChannelId,
				type: c.type,
				name: c.name ?? undefined,
			};
		},
		fromText(text, scope) {
			const match = firstAndRest(ID_FIRST, text);
			const c = match && scope.guilds.channel(match[0] as ChannelId);
			if (!c || c.guildId !== scope.guildId) return notFound("channel");
			if (THREAD_TYPES.includes(c.type))
				return new ArgError((t) => t.framework.args.thread, {
					page: "/arg/channel/thread-not-allowed",
				});
			if (!allowed(c.type)) return wrongType;
			return {
				value: { id: c.id, type: c.type, name: c.name },
				rest: match[1],
			};
		},
	};
}

/** A user by mention or id. */
export function user(opts: { description: ArgDescription }): Arg<UserArg> {
	return {
		kind: "user",
		description: opts.description,
		inGuild: true,
		option: (t) => ({
			type: d.ApplicationCommandOptionType.User,
			...plainField("description", localize(opts.description, t)),
			required: true,
		}),
		fromSlash(value) {
			const id = value?.value;
			return typeof id === "string"
				? { id: id as UserId }
				: notFound("user");
		},
		fromText(text) {
			const match = firstAndRest(ID_FIRST, text);
			return match
				? { value: { id: match[0] as UserId }, rest: match[1] }
				: notFound("user");
		},
	};
}

/**
 * One of this server's custom emojis: the emoji itself (`<:name:id>`) or its id. Only the
 * id is known here; `ctx.discord.emoji` fetches the rest.
 */
export function emoji(opts: {
	description: ArgDescription;
	/** on slash, suggest the server's emojis by name as it's typed */
	suggest?: boolean;
}): Arg<EmojiArg> {
	const parse = (text: string, scope: ArgScope) => {
		const match = firstAndRest(
			/^[\S\s]*?([0-9]{14,})[^\s]*?(?:\s+|$)([\S\s]*)$/,
			text,
		);
		if (
			!match ||
			scope.guildId === undefined ||
			!scope.guilds.hasEmoji(scope.guildId, match[0])
		)
			return notFound("emoji");
		return { value: { id: match[0] }, rest: match[1] };
	};
	return {
		kind: "emoji",
		description: opts.description,
		inGuild: true,
		option: opts.suggest
			? (t: Catalog) => ({
					...stringOption(opts.description)(t),
					autocomplete: true,
				})
			: stringOption(opts.description),
		fromSlash(value, _resolved, scope) {
			const r = parse(slashString(value) ?? "", scope);
			return r instanceof ArgError ? r : r.value;
		},
		fromText: parse,
		...(opts.suggest && {
			// the server's emojis whose name has what's typed (its colons left out), by id
			autocomplete: (typed: string, ctx: Ctx) => {
				const guildId = ctx.guild?.id;
				if (guildId === undefined) return [];
				const want = typed.replace(/:/g, "").trim().toLowerCase();
				return ctx.guilds
					.emojis(guildId)
					.filter((e) => e.name.toLowerCase().includes(want))
					.slice(0, MAX_AUTOCOMPLETE_CHOICES)
					.map((e) => ({
						name: userPlain(`:${e.name}:`),
						value: e.id,
					}));
			},
		}),
	};
}

/**
 * A file the user attaches to the slash command (slash only: a command with one needs
 * `text: false`). `fileTypes`: "image", "video", "audio" or extensions like ".png".
 */
export function attachment(opts: {
	description: ArgDescription;
	fileTypes?: ("image" | "video" | "audio" | `.${string}`)[];
}): Arg<d.APIAttachment> {
	return {
		kind: "attachment",
		description: opts.description,
		inGuild: false,
		option: (t) => ({
			type: d.ApplicationCommandOptionType.Attachment,
			...plainField("description", localize(opts.description, t)),
			required: true,
			...(opts.fileTypes ? { file_types: opts.fileTypes } : {}),
		}),
		fromSlash(value, resolved) {
			const id = value?.value;
			const a =
				typeof id === "string"
					? ownGet(resolved?.attachments ?? {}, id)
					: undefined;
			return a ?? notFound("attachment");
		},
		fromText: () => notFound("attachment"),
	};
}

/** Where a message link points: guild, channel and message ids. */
const MESSAGE_LINK_IDS = /[0-9]{5,}/g;

/**
 * A message by its link (Copy Message Link), fetched when the command runs: a link to
 * another server, or to a channel or message the bot can't see, is an argument error.
 * In text it is one word.
 */
export function messageLink(opts: {
	description: ArgDescription;
}): Arg<FetchedMessage, { channelId: ChannelId; messageId: MessageId }> {
	const parse = (link: string, scope: ArgScope) => {
		const [guildId, channelId, messageId, extra] = (link.match(
			MESSAGE_LINK_IDS,
		) ?? []) as [GuildId?, ChannelId?, MessageId?, string?];
		if (
			guildId === undefined ||
			channelId === undefined ||
			messageId === undefined ||
			extra !== undefined
		)
			return notFound("message");
		if (scope.guildId === undefined || scope.guildId !== guildId)
			return new ArgError((t) => t.framework.args.otherServer, {
				page: "/arg/message/different-server",
			});
		if (scope.guilds.channel(channelId)?.guildId !== guildId)
			return ArgError.because(
				(t) => t.framework.args.cantFindChannel(`<#${channelId}>`),
				(t) => t.framework.args.channelNotFound,
			);
		return { channelId, messageId };
	};
	return {
		kind: "message",
		description: opts.description,
		// the link names its server and parse checks it (outside a server it never matches),
		// so the commands that take one don't need to require a guild
		inGuild: false,
		option: stringOption(opts.description),
		fromSlash: (value, _resolved, scope) =>
			parse(slashString(value) ?? "", scope),
		fromText(text, scope) {
			const match = firstAndRest(WORD, text.trim());
			if (!match) return notFound("message");
			const p = parse(match[0], scope);
			return p instanceof ArgError ? p : { value: p, rest: match[1] };
		},
		async resolve({ channelId, messageId }, ctx) {
			return (
				(await ctx.discord.fetchMessage(channelId, messageId)) ??
				ArgError.because(
					(t) => t.framework.args.cantFindMessage(`<#${channelId}>`),
					(t) => t.framework.args.messageNotFound,
				)
			);
		},
	};
}
