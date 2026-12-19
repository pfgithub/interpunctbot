// Arguments that name something on Discord: a channel, a user, one of the server's emojis,
// or an attached file.

import { userPlain } from "../i18n";
import * as d from "discord-api-types/v10";
import type { Ctx } from "../context";
import { MAX_AUTOCOMPLETE_CHOICES } from "../limits";
import { ownGet } from "../../../lib/safekeys";
import type { ChannelId, UserId } from "../../../lib/snowflake";
import {
	ArgError,
	firstAndRest,
	ID_FIRST,
	notFound,
	slashString,
	stringOption,
	type Arg,
	type ArgDescription,
	type ArgScope,
} from "./core";

const THREAD_TYPES: readonly number[] = [
	d.ChannelType.AnnouncementThread,
	d.ChannelType.PublicThread,
	d.ChannelType.PrivateThread,
];

/** The server's channels that aren't threads: what a channel argument takes by default. */
const NOT_THREAD_TYPES: readonly d.ChannelType[] = [
	d.ChannelType.GuildText,
	d.ChannelType.GuildVoice,
	d.ChannelType.GuildCategory,
	d.ChannelType.GuildAnnouncement,
	d.ChannelType.GuildStageVoice,
	d.ChannelType.GuildForum,
	d.ChannelType.GuildMedia,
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
	description?: ArgDescription;
	/**
	 * allowed channel types (default: any channel that isn't a thread); the slash option's
	 * picker offers only these
	 */
	types?: readonly d.ChannelType[];
}): Arg<ChannelArg> {
	const types = opts.types ?? NOT_THREAD_TYPES;
	const allowed = (type: d.ChannelType) => types.includes(type);
	const wrongType = new ArgError({ page: "/arg/channel/not-found" });
	return {
		kind: "channel",
		description: opts.description,
		inGuild: true,
		option: () => ({
			type: d.ApplicationCommandOptionType.Channel,
			required: true,
			channel_types: [...types],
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
			if (!allowed(c.type) && THREAD_TYPES.includes(c.type))
				return new ArgError({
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
export function user(opts: { description?: ArgDescription }): Arg<UserArg> {
	return {
		kind: "user",
		description: opts.description,
		inGuild: true,
		option: () => ({
			type: d.ApplicationCommandOptionType.User,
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
	description?: ArgDescription;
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
			? () => ({
					...stringOption(),
					autocomplete: true,
				})
			: stringOption,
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
	description?: ArgDescription;
	fileTypes?: ("image" | "video" | "audio" | `.${string}`)[];
}): Arg<d.APIAttachment> {
	// no /arg page: the reason in words
	const noneGiven = new ArgError({
		message: (t) => t.framework.args.noneGiven("attachment"),
	});
	return {
		kind: "attachment",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: d.ApplicationCommandOptionType.Attachment,
			required: true,
			...(opts.fileTypes ? { file_types: opts.fileTypes } : {}),
		}),
		fromSlash(value, resolved) {
			const id = value?.value;
			const a =
				typeof id === "string"
					? ownGet(resolved?.attachments ?? {}, id)
					: undefined;
			return a ?? noneGiven;
		},
		fromText: () => noneGiven,
	};
}
