// Argument kinds. Each one gives the slash option it registers, reads that option's value,
// and parses itself from the start of a text command's remaining words, resolved against
// our own guild state. Text errors name an /arg/… docs page.

import * as d from "discord-api-types/v10";
import Fuse from "fuse.js";
import type { Ctx, FetchedMessage, GuildLookup } from "./context";
import { durationFromSlash, durationFromText } from "./duration";
import { escapeNoPings } from "./message";
import { roleDisplay } from "./requires";
import { comparePositions } from "../../lib/role-order";
import { ownGet } from "../../lib/safekeys";

/** Why an argument didn't parse: a docs page (text) and a short message (slash). */
export class ArgError {
	constructor(
		/** The docs page that explains the error (`/arg/…`): its summary is shown with the usage. */
		readonly page: string | undefined,
		/** the short reason, shown when there is no page or reason */
		readonly message: string,
		/** shown before the usage */
		readonly details?: string,
		/** the reason in words for the user, shown instead of a page (because()) */
		readonly reason?: string,
	) {}

	/** An error with no docs page: `reason` says what went wrong, written for the user. */
	static because(reason: string, message: string): ArgError {
		return new ArgError(undefined, message, undefined, reason);
	}
}

/** Where arguments resolve: the guild the command runs in. */
type ArgScope = { guildId: string | undefined; guilds: GuildLookup };

type SlashValue = d.APIApplicationCommandInteractionDataBasicOption;
type Resolved = d.APIInteractionDataResolved | undefined;

/** A suggestion while a slash option is typed: `value` is what the option becomes. */
export type Choice = { name: string; value: string };
type Autocomplete = (typed: string, ctx: Ctx) => Choice[] | Promise<Choice[]>;

/**
 * An argument kind. `P` is what parsing gives; it is the value unless the kind has a
 * `resolve` step, which turns it into the value with a call to Discord (a message link
 * becomes the message). Resolving runs after every argument has parsed.
 */
export type Arg<T, P = T> = {
	readonly kind: string;
	readonly description: string;
	/** needs a guild to resolve (the command must require one) */
	readonly inGuild: boolean;
	option(): Omit<d.APIApplicationCommandBasicOption, "name">;
	fromSlash(
		value: SlashValue | undefined,
		resolved: Resolved,
		scope: ArgScope,
	): P | ArgError;
	/** Parses from the start of `text`; `rest` is what's left for the next argument. */
	fromText(
		text: string,
		scope: ArgScope,
	): { value: P; rest: string } | ArgError;
	/** only in the text command: the slash command has no such option */
	readonly textOnly?: true;
	/** in text it takes the rest of the message, so it must be the last argument */
	readonly takesRest?: true;
	/** the parsed value as the argument's value; without it, the parsed value is */
	resolve?(parsed: P, ctx: Ctx): Promise<T | ArgError>;
	/** suggestions while a slash option is typed */
	autocomplete?: Autocomplete;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a command holds arguments of every parsed type
export type AnyArg = Arg<unknown, any>;

/**
 * Each argument's value: its `resolve` step on the parsed value where it has one (in
 * order; the first error stops). An argument left out (undefined) isn't resolved.
 */
export async function resolveArgs(
	args: { readonly [name: string]: AnyArg },
	parsed: { [name: string]: unknown },
	ctx: Ctx,
): Promise<{ [name: string]: unknown } | ArgError> {
	const out = { ...parsed };
	for (const [name, a] of Object.entries(args)) {
		const value = ownGet(parsed, name);
		if (!a.resolve || value === undefined) continue;
		const r = await a.resolve(value, ctx);
		if (r instanceof ArgError) return r;
		out[name] = r;
	}
	return out;
}

const notFound = (kind: string) =>
	new ArgError(`/arg/${kind}/not-found`, `no ${kind} given`);

const ID_FIRST = /^[\S\s]*?([0-9]{14,})[^\s]*\s*([\S\s]*)$/;
const WORD = /^([\S]+)\s*([\S\s]*)/m;
/** A two-group pattern's match (ID_FIRST, WORD and others) as [first, rest]. */
function firstAndRest(
	pattern: RegExp,
	text: string,
): [string, string] | undefined {
	const match = pattern.exec(text);
	// neither group is optional, so a match sets both
	return match ? [match[1]!, match[2]!] : undefined;
}
const THREAD_TYPES: readonly number[] = [
	d.ChannelType.AnnouncementThread,
	d.ChannelType.PublicThread,
	d.ChannelType.PrivateThread,
];

export type ChannelArg = { id: string; type: number; name: string | undefined };
export type EmojiArg = { id: string };
export type RoleArg = { id: string; name: string };
export type UserArg = { id: string };

function channel(opts: {
	description: string;
	/** allowed channel types (default: any channel that isn't a thread) */
	types?: readonly d.ChannelType[];
}): Arg<ChannelArg> {
	const allowed = (type: number) =>
		opts.types ? opts.types.includes(type) : !THREAD_TYPES.includes(type);
	const wrongType = new ArgError(
		"/arg/channel/not-found",
		"this kind of channel can't be used here",
	);
	return {
		kind: "channel",
		description: opts.description,
		inGuild: true,
		option: () => ({
			type: d.ApplicationCommandOptionType.Channel,
			description: opts.description,
			required: true,
			channel_types: opts.types ? [...opts.types] : undefined,
		}),
		fromSlash(value, resolved) {
			const id = value?.value;
			const c =
				typeof id === "string" ? resolved?.channels?.[id] : undefined;
			if (!c) return notFound("channel");
			if (!allowed(c.type)) return wrongType;
			return { id: c.id, type: c.type, name: c.name ?? undefined };
		},
		fromText(text, scope) {
			const match = firstAndRest(ID_FIRST, text);
			const c = match && scope.guilds.channel(match[0]);
			if (!c || c.guildId !== scope.guildId) return notFound("channel");
			if (THREAD_TYPES.includes(c.type))
				return new ArgError(
					"/arg/channel/thread-not-allowed",
					"threads can't be used here",
				);
			if (!allowed(c.type)) return wrongType;
			return {
				value: { id: c.id, type: c.type, name: c.name },
				rest: match[1],
			};
		},
	};
}

/**
 * A channel of `types` by mention, id or name in any case; in text it takes the rest of the
 * message (so it comes last, like `words`). None found is `undefined`, for the command to
 * answer in its own words (`ticket category` names the category it couldn't find).
 */
function channelByName(opts: {
	description: string;
	types: readonly d.ChannelType[];
}): Arg<ChannelArg | undefined> {
	const allowed = (type: number) => opts.types.includes(type);
	return {
		kind: "channel",
		takesRest: true,
		description: opts.description,
		inGuild: true,
		option: () => ({
			type: d.ApplicationCommandOptionType.Channel,
			description: opts.description,
			required: true,
			channel_types: [...opts.types],
		}),
		fromSlash(value, resolved) {
			const id = value?.value;
			const c =
				typeof id === "string" ? resolved?.channels?.[id] : undefined;
			return c && allowed(c.type)
				? { id: c.id, type: c.type, name: c.name ?? undefined }
				: undefined;
		},
		fromText(text, scope) {
			const asked = text.trim();
			const id = /^<#(\d+)>$/.exec(asked)?.[1] ?? asked;
			const found = scope.guildId
				? scope.guilds
						.guildChannels(scope.guildId)
						.find(
							(c) =>
								allowed(c.type) &&
								(c.id === id ||
									c.name?.toUpperCase() ===
										asked.toUpperCase()),
						)
				: undefined;
			return {
				value: found && {
					id: found.id,
					type: found.type,
					name: found.name,
				},
				rest: "",
			};
		},
	};
}

/**
 * The roles the text names: by mention or id (one), by exact name (any case, an optional
 * @; every role with that name), or with `fuzzy`, when no name is exact, by similar names
 * (fuse.js, highest role first). Empty: none found.
 */
function rolesNamed(
	text: string,
	scope: ArgScope,
	fuzzy: boolean,
): { roles: RoleArg[]; similar: boolean } {
	const name = text.trim();
	const guildId = scope.guildId;
	if (!name || guildId === undefined) return { roles: [], similar: false };
	const id = /^[\S\s]*?([0-9]{16,})[\S\s]*$/.exec(name)?.[1];
	if (id) {
		const r = scope.guilds.role(guildId, id);
		return { roles: r ? [{ id: r.id, name: r.name }] : [], similar: false };
	}
	const lower = name.toLowerCase();
	const exact = scope.guilds.roles(guildId).filter((r) => {
		const n = r.name.trim().toLowerCase();
		return n === lower || "@" + n === lower;
	});
	const found =
		exact.length || !fuzzy
			? exact
			: similarRoles(scope.guilds.roles(guildId), name);
	return {
		roles: found.map((r) => ({ id: r.id, name: r.name })),
		similar: exact.length === 0,
	};
}

/**
 * A role by mention, id or exact name. In text it takes the rest of the message. With
 * `fuzzy`, a name that matches no role exactly is looked up by similarity: the
 * roles whose names are similar (fuse.js, highest role first); one is the role, several
 * an error that lists them.
 */
function role(opts: { description: string; fuzzy?: true }): Arg<RoleArg> {
	return {
		kind: "role",
		description: opts.description,
		inGuild: true,
		option: roleOption(opts.description),
		fromSlash(value, resolved) {
			const id = value?.value;
			const r =
				typeof id === "string" ? resolved?.roles?.[id] : undefined;
			return r ? { id: r.id, name: r.name } : notFound("role");
		},
		fromText(text, scope) {
			const name = text.trim();
			const { roles: found, similar } = rolesNamed(
				name,
				scope,
				!!opts.fuzzy,
			);
			const [only] = found;
			if (only && found.length === 1) return { value: only, rest: "" };
			if (found.length === 0 || scope.guildId === undefined)
				return notFound("role");
			const guildId = scope.guildId;
			const listed =
				"\n> " +
				found
					.map(
						(r) =>
							roleDisplay(scope.guilds, guildId, r.id) +
							(found.length <= 4 ? " (`" + r.id + "`)" : ""),
					)
					.join(", ");
			return new ArgError(
				"/arg/role/multiple-found",
				similar
					? "several roles have similar names"
					: "several roles have this name",
				(similar
					? `There are ${found.length} roles with names similar to ${escapeNoPings(name)}. Either be more specific or use a Role ID.`
					: `There are ${found.length} roles named ${escapeNoPings(name)}. Either rename the others or use a Role ID.`) +
					listed,
			);
		},
	};
}

/**
 * Every role the text names: as `role`, but several roles
 * with the name, or with `fuzzy` several similar names, are all taken. On slash, one role.
 */
function roles(opts: { description: string; fuzzy?: true }): Arg<RoleArg[]> {
	return {
		kind: "role",
		description: opts.description,
		inGuild: true,
		option: roleOption(opts.description),
		fromSlash(value, resolved) {
			const id = value?.value;
			const r =
				typeof id === "string" ? resolved?.roles?.[id] : undefined;
			return r ? [{ id: r.id, name: r.name }] : notFound("role");
		},
		fromText(text, scope) {
			const found = rolesNamed(text, scope, !!opts.fuzzy).roles;
			return found.length ? { value: found, rest: "" } : notFound("role");
		},
	};
}

function roleOption(description: string) {
	return () => ({
		type: d.ApplicationCommandOptionType.Role as const,
		description,
		required: true,
	});
}

/** Roles whose names are similar to `name`, highest first (comparePositions), by fuse.js. */
function similarRoles<R extends { id: string; name: string; position: number }>(
	candidates: R[],
	name: string,
): R[] {
	const ordered = [...candidates].sort((a, b) => comparePositions(b, a));
	const fuse = new Fuse(ordered, {
		shouldSort: false,
		threshold: 0.2,
		location: 0,
		distance: 100,
		minMatchCharLength: 1,
		keys: ["name"],
	});
	return fuse.search(name).map((r) => r.item);
}

/** A user by mention or id. */
function user(opts: { description: string }): Arg<UserArg> {
	return {
		kind: "user",
		description: opts.description,
		inGuild: true,
		option: () => ({
			type: d.ApplicationCommandOptionType.User,
			description: opts.description,
			required: true,
		}),
		fromSlash(value) {
			const id = value?.value;
			return typeof id === "string" ? { id } : notFound("user");
		},
		fromText(text) {
			const match = firstAndRest(ID_FIRST, text);
			return match
				? { value: { id: match[0] }, rest: match[1] }
				: notFound("user");
		},
	};
}

function stringOption(description: string) {
	return () => ({
		type: d.ApplicationCommandOptionType.String as const,
		description,
		required: true,
	});
}
function slashString(value: SlashValue | undefined): string | undefined {
	return typeof value?.value === "string" ? value.value : undefined;
}

/** One word (the whole option value on slash). */
function word(opts: {
	description: string;
	/** suggestions while the slash option is typed (e.g. a rule id from the database) */
	autocomplete?: Autocomplete;
}): Arg<string> {
	return {
		kind: "word",
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(opts.description)(),
			autocomplete: opts.autocomplete !== undefined,
		}),
		autocomplete: opts.autocomplete,
		fromSlash: (value) => slashString(value) ?? notFound("word"),
		fromText(text) {
			const match = firstAndRest(WORD, text);
			return match
				? { value: match[0], rest: match[1] }
				: notFound("word");
		},
	};
}

/**
 * A name that may have spaces: text in backticks (`` `my command` ``), or else one word.
 * The backticks count only when text follows them on the same line, and
 * text in them that markdown would change is refused. On slash, the option as typed.
 */
function backtick(opts: { description: string }): Arg<string> {
	return {
		kind: "backtick",
		description: opts.description,
		inGuild: false,
		option: stringOption(opts.description),
		fromSlash(value) {
			const v = slashString(value);
			return v?.trim() ? v : notFound("backtick");
		},
		fromText(text) {
			if (!text.trim()) return notFound("backtick");
			const quoted = firstAndRest(/^`(.+?)`(.+)$/, text);
			if (!quoted) {
				const match = firstAndRest(WORD, text);
				return match
					? { value: match[0], rest: match[1] }
					: notFound("backtick");
			}
			const [inside, rest] = quoted;
			if (escapeNoPings(inside) !== inside)
				return new ArgError(
					"/arg/backtick/unsafe",
					"markdown in the backticks",
				);
			return { value: inside.trim(), rest: rest.trim() };
		},
	};
}

/** The rest of the message: must be the last argument. */
function words(opts: {
	description: string;
	/** suggestions while the slash option is typed */
	autocomplete?: Autocomplete;
}): Arg<string> {
	return {
		kind: "words",
		takesRest: true,
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(opts.description)(),
			autocomplete: opts.autocomplete !== undefined,
		}),
		autocomplete: opts.autocomplete,
		fromSlash: (value) => slashString(value) ?? "",
		fromText: (text) => ({ value: text.trim(), rest: "" }),
	};
}

/**
 * One of a few words, in any case on text. `values` maps each value to its name in the
 * slash command's choices. `noSpace`: in text, the value may run into what follows (`<10m`
 * is `<`, then `10m`).
 */
function oneOf<T extends string>(opts: {
	description: string;
	values: { readonly [value in T]: string };
	noSpace?: true;
}): Arg<T> {
	const values = Object.keys(opts.values) as T[];
	const find = (typed: string) =>
		values.find((v) => v.toLowerCase() === typed.toLowerCase());
	const expected = (got?: string) =>
		new ArgError(
			"/arg/enum/not-found",
			"expected " + values.join(" | "),
			"Expected " +
				values.map(escapeNoPings).join(" | ") +
				(got === undefined ? "" : ", got " + escapeNoPings(got)),
		);
	return {
		kind: "enum",
		description: opts.description,
		inGuild: false,
		option: () => ({
			...stringOption(opts.description)(),
			choices: values.map((value) => ({
				name: opts.values[value],
				value,
			})),
		}),
		fromSlash(value) {
			const v = slashString(value);
			return (v !== undefined && find(v)) || expected(v);
		},
		fromText(text) {
			if (opts.noSpace) {
				const typed = text.trimStart();
				const v = values.find((value) =>
					typed.toLowerCase().startsWith(value.toLowerCase()),
				);
				return v
					? { value: v, rest: typed.slice(v.length).trim() }
					: expected();
			}
			const match = firstAndRest(WORD, text);
			if (!match) return expected();
			const v = find(match[0]);
			return v ? { value: v, rest: match[1] } : expected(match[0]);
		},
	};
}

/**
 * `inner`, written before `separator` in text (`@role -> @other role`): the text up to the
 * separator is `inner`'s, the rest is the next argument's. Without the separator it's an
 * argument error on the page `page` (the command's own, which shows how to write it). On
 * slash it is `inner`.
 */
function before<T, P>(
	separator: string,
	inner: Arg<T, P>,
	opts: { page: string },
): Arg<T, P> {
	return {
		...inner,
		fromText(text, scope) {
			const at = text.indexOf(separator);
			if (at < 0) return new ArgError(opts.page, `expected ${separator}`);
			const r = inner.fromText(text.slice(0, at).trim(), scope);
			if (r instanceof ArgError) return r;
			if (r.rest.trim())
				return new ArgError(opts.page, `expected ${separator}`);
			return {
				value: r.value,
				rest: text.slice(at + separator.length).trim(),
			};
		},
	};
}

/** A tagged argument's value: which keyword was given, and its argument's value. */
type Tagged<K extends { [tag: string]: Arg<unknown> }> = {
	[T in keyof K]: {
		tag: T;
		value: K[T] extends Arg<infer V> ? V : never;
	};
}[keyof K];

/**
 * A keyword, then the argument it selects (`channel #general`, `user @someone`), for a
 * text syntax where one word decides what follows. The keyword is matched in any case and
 * errors as `oneOf`'s; the argument's own errors are its own. Text only: a command with one
 * needs `slash: false` (a slash command has one subcommand per keyword instead).
 */
function tagged<K extends { [tag: string]: Arg<unknown> }>(opts: {
	description: string;
	kinds: K;
}): Arg<Tagged<K>> {
	const tags = Object.keys(opts.kinds);
	// the tagged value is what each kind parses; a kind that resolves would skip its resolve
	for (const [tag, a] of Object.entries(opts.kinds))
		if (a.resolve)
			throw new Error(
				`tagged: ${tag} (${a.kind}) resolves after parsing`,
			);
	const keyword = oneOf({
		description: opts.description,
		values: Object.fromEntries(tags.map((t) => [t, t])),
	});
	const kinds = new Map<string, Arg<unknown>>(Object.entries(opts.kinds));
	return {
		kind: "tagged",
		description: opts.description,
		inGuild: [...kinds.values()].some((a) => a.inGuild),
		option: stringOption(opts.description),
		fromSlash: () => notFound("tagged"),
		fromText(text, scope) {
			const tag = keyword.fromText(text, scope);
			if (tag instanceof ArgError) return tag;
			const inner = kinds.get(tag.value)!.fromText(tag.rest, scope);
			if (inner instanceof ArgError) return inner;
			return {
				value: { tag: tag.value, value: inner.value } as Tagged<K>,
				rest: inner.rest,
			};
		},
	};
}

/**
 * One of this server's custom emojis: the emoji itself (`<:name:id>`) or its id. Only the
 * id is known here; `ctx.discord.emoji` fetches the rest.
 */
function emoji(opts: { description: string }): Arg<EmojiArg> {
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
		option: stringOption(opts.description),
		fromSlash(value, _resolved, scope) {
			const r = parse(slashString(value) ?? "", scope);
			return r instanceof ArgError ? r : r.value;
		},
		fromText: parse,
	};
}

/**
 * A number, read from text as JavaScript reads `+word` ("1.5", "-3" and "1e2" are
 * numbers). `integer`: the slash option takes whole numbers only; the text form still
 * reads any number, so the command can say what's wrong with it.
 */
function number(opts: { description: string; integer?: true }): Arg<number> {
	return {
		kind: "number",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: opts.integer
				? d.ApplicationCommandOptionType.Integer
				: d.ApplicationCommandOptionType.Number,
			description: opts.description,
			required: true,
		}),
		fromSlash: (value) =>
			typeof value?.value === "number" ? value.value : notFound("number"),
		fromText(text) {
			const match = firstAndRest(WORD, text);
			if (!match || Number.isNaN(+match[0])) return notFound("number");
			return { value: +match[0], rest: match[1] };
		},
	};
}

/**
 * A duration in milliseconds ("1h 30min"); suggests completions on slash unless
 * `autocomplete: false` (a slash option registered without them).
 */
function duration(opts: {
	description: string;
	autocomplete?: false;
}): Arg<number> {
	const suggest = opts.autocomplete !== false;
	return {
		kind: "duration",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: d.ApplicationCommandOptionType.String,
			description: opts.description,
			required: true,
			autocomplete: suggest,
		}),
		fromSlash(value) {
			const r = durationFromSlash(slashString(value) ?? "");
			return (
				r.ms ??
				new ArgError(
					"/arg/duration/not-found",
					r.error ?? "no duration",
				)
			);
		},
		fromText(text) {
			const r = durationFromText(text);
			if ("error" in r)
				return new ArgError("/arg/duration/" + r.error, r.error);
			return { value: r.ms, rest: r.rest };
		},
		autocomplete: suggest
			? (typed) =>
					durationFromSlash(typed).suggestions.map((s) => ({
						name: s,
						value: s,
					}))
			: undefined,
	};
}

/** The argument may be left out: `undefined` then. */
function optional<T, P>(inner: Arg<T, P>): Arg<T | undefined, P | undefined> {
	return {
		...inner,
		resolve:
			inner.resolve && ((parsed, ctx) => inner.resolve!(parsed!, ctx)),
		option: () => ({ ...inner.option(), required: false }),
		fromSlash: (value, resolved, scope) =>
			value === undefined
				? undefined
				: inner.fromSlash(value, resolved, scope),
		fromText: (text, scope) =>
			text.trim()
				? inner.fromText(text, scope)
				: { value: undefined, rest: "" },
	};
}

/**
 * An argument only the text command takes (`undefined` in the slash command, which has no
 * such option), e.g. words that old text commands accepted and now ignore.
 */
function textOnly<T, P>(inner: Arg<T, P>): Arg<T | undefined, P | undefined> {
	const o = optional(inner);
	return { ...o, textOnly: true, fromSlash: () => undefined };
}

/**
 * `inner`, then `parse` on its value: undefined refuses it as an argument error with the
 * message `error` (e.g. a number at the start of a word).
 */
function refine<T, U>(
	inner: Arg<T>,
	opts: {
		parse: (value: T) => U | undefined;
		error: string;
		/**
		 * the docs page of every text error, the inner argument's included (default: the
		 * inner kind's not-found page for this error, the inner argument's own pages)
		 */
		page?: string;
	},
): Arg<U> {
	if (inner.resolve)
		throw new Error(`refine: ${inner.kind} resolves after parsing`);
	const invalid = new ArgError(
		opts.page ?? `/arg/${inner.kind}/not-found`,
		opts.error,
	);
	const parse = (value: T) => opts.parse(value) ?? invalid;
	return {
		...inner,
		// refines what parsing gives; a kind that resolves isn't refined
		resolve: undefined,
		fromSlash(value, resolved, scope) {
			const v = inner.fromSlash(value, resolved, scope);
			return v instanceof ArgError ? v : parse(v);
		},
		fromText(text, scope) {
			const r = inner.fromText(text, scope);
			if (r instanceof ArgError) return opts.page ? invalid : r;
			const v = parse(r.value);
			return v instanceof ArgError ? v : { value: v, rest: r.rest };
		},
	};
}

/**
 * A file the user attaches to the slash command (slash only: a command with one needs
 * `text: false`). `fileTypes`: "image", "video", "audio" or extensions like ".png".
 */
function attachment(opts: {
	description: string;
	fileTypes?: ("image" | "video" | "audio" | `.${string}`)[];
}): Arg<d.APIAttachment> {
	return {
		kind: "attachment",
		description: opts.description,
		inGuild: false,
		option: () => ({
			type: d.ApplicationCommandOptionType.Attachment,
			description: opts.description,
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
function messageLink(opts: {
	description: string;
}): Arg<FetchedMessage, { channelId: string; messageId: string }> {
	const parse = (link: string, scope: ArgScope) => {
		const [guildId, channelId, messageId, extra] =
			link.match(MESSAGE_LINK_IDS) ?? [];
		if (
			guildId === undefined ||
			channelId === undefined ||
			messageId === undefined ||
			extra !== undefined
		)
			return notFound("message");
		if (scope.guildId === undefined || scope.guildId !== guildId)
			return new ArgError(
				"/arg/message/different-server",
				"that message is on a different server",
			);
		if (scope.guilds.channel(channelId)?.guildId !== guildId)
			return ArgError.because(
				`I could not find the channel <#${channelId}>. Maybe I don't have permission to view it?`,
				"channel not found",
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
					`I could not find the message you linked in <#${channelId}>. Maybe I don't have permission to view it? Make sure I have permission to Read Messages and View Message History.`,
					"message not found",
				)
			);
		},
	};
}

export const arg = {
	attachment,
	before,
	message: messageLink,
	backtick,
	channel,
	channelByName,
	role,
	roles,
	user,
	word,
	words,
	emoji,
	oneOf,
	tagged,
	number,
	duration,
	optional,
	refine,
	textOnly,
};
