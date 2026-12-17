// What every argument kind is made of (args.ts): the Arg type, ArgError, resolving parsed
// values, and the patterns and slash-option helpers the kinds share.

import * as d from "discord-api-types/v10";
import type { Ctx, GuildLookup } from "../context";
import { ownGet } from "../../../lib/safekeys";
import type { GuildId } from "../../../lib/snowflake";
import type { Catalog, LocalizedPlain, PlainLike } from "../i18n";

/** Why an argument didn't parse: a docs page (text) and a short message (slash). */
export class ArgError {
	constructor(
		/** the short reason, shown when nothing explains it */
		readonly message: LocalizedPlain,
		/**
		 * What explains it to the user: the docs page about the error (`/arg/…`, its
		 * summary shown with the usage, `details` before it), or the reason in words
		 * (because()).
		 */
		readonly why?:
			| { page: string; details?: LocalizedPlain }
			| { reason: LocalizedPlain },
	) {}

	/** the docs page about the error, if it has one */
	get page(): string | undefined {
		return this.why && "page" in this.why ? this.why.page : undefined;
	}
	/** shown before the usage, with the page */
	get details(): LocalizedPlain | undefined {
		return this.why && "page" in this.why ? this.why.details : undefined;
	}
	/** the reason in words, shown instead of a page */
	get reason(): LocalizedPlain | undefined {
		return this.why && "reason" in this.why ? this.why.reason : undefined;
	}

	/** An error with no docs page: `reason` says what went wrong, written for the user. */
	static because(reason: LocalizedPlain, message: LocalizedPlain): ArgError {
		return new ArgError(message, { reason });
	}
}

/** Where arguments resolve: the guild the command runs in. */
export type ArgScope = { guildId: GuildId | undefined; guilds: GuildLookup };

type SlashValue = d.APIApplicationCommandInteractionDataBasicOption;
type Resolved = d.APIInteractionDataResolved | undefined;

/** A suggestion while a slash option is typed: `value` is what the option becomes. */
export type Choice = { name: PlainLike; value: string };
export type Autocomplete = (
	typed: string,
	ctx: Ctx,
) => Choice[] | Promise<Choice[]>;

/**
 * An argument kind. `P` is what parsing gives; it is the value unless the kind has a
 * `resolve` step, which turns it into the value with a call to Discord (a message link
 * becomes the message). Resolving runs after every argument has parsed.
 */
export type Arg<T, P = T> = {
	readonly kind: string;
	/**
	 * the slash option's description: needed where the argument is a slash option
	 * (registration fails without one), not for a text-only argument or command
	 */
	readonly description?: ArgDescription;
	/** it may be left out (optional()) */
	readonly optional?: true;
	/** needs a guild to resolve (the command must require one) */
	readonly inGuild: boolean;
	/**
	 * the slash option with its texts in the locale of `t`, but for its name and
	 * description (src/bot/framework/slash.ts adds them)
	 */
	option(
		t: Catalog,
	): Omit<d.APIApplicationCommandBasicOption, "name" | "description">;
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

export const notFound = (kind: string) =>
	new ArgError((t) => t.framework.args.noneGiven(kind), {
		page: `/arg/${kind}/not-found`,
	});

/** An id in the text's first word (a mention like <@!1…> or <#1…>, or the bare id), then the rest. */
export const ID_FIRST = /^\s*[^\s0-9]*([0-9]{14,})\S*\s*([\S\s]*)$/;
export const WORD = /^([\S]+)\s*([\S\s]*)/m;
/** A two-group pattern's match (ID_FIRST, WORD and others) as [first, rest]. */
export function firstAndRest(
	pattern: RegExp,
	text: string,
): [string, string] | undefined {
	const match = pattern.exec(text);
	// neither group is optional, so a match sets both
	return match ? [match[1]!, match[2]!] : undefined;
}

/** An argument's description, from the catalog. */
export type ArgDescription = LocalizedPlain;

export function stringOption() {
	return {
		type: d.ApplicationCommandOptionType.String as const,
		required: true,
	};
}
export function slashString(value: SlashValue | undefined): string | undefined {
	return typeof value?.value === "string" ? value.value : undefined;
}
