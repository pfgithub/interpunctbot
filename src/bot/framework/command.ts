// Commands. One definition gives the text command, the slash command, the docs page and
// the usage counter's names; `run` serves both forms.

import type * as d from "discord-api-types/v10";
import { ArgError, resolveArgs, type AnyArg, type Arg } from "./args";
import type { Ctx, CtxFor } from "./context";
import type { Text } from "./message";
import { checkRequires, type Requires } from "./requires";
import { handlerResponse, type Response } from "./response";

export type Args = { [name: string]: AnyArg };
type ArgValues<A extends Args> = {
	// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any parsed type
	[K in keyof A]: A[K] extends Arg<infer T, any> ? T : never;
};

/**
 * How the usage line shows an argument, where its key and whether it's required don't say
 * it: its placeholder (`label`; several where one argument reads as more than one), whether
 * it's shown as optional, or `hidden`. A string is the label.
 */
type ArgDocs =
	| string
	| {
			label?: string | readonly string[];
			optional?: boolean;
			hidden?: true;
	  };

export type CommandDocs<A extends Args = Args> =
	| {
			/** default: /help/ and the name with / for spaces */
			path?: string;
			/**
			 * The usage line is the name and each argument's placeholder: its key (`_` as a
			 * space), <required> or [optional] as the argument is. These change that.
			 */
			args?: { readonly [K in keyof A]?: ArgDocs };
			description: string;
			/**
			 * The slash description, where `description` is over Discord's 100 characters
			 * and would be cut off in the command list
			 */
			slashDescription?: string;
			extendedDescription?: string;
			examples: ({ in: string; out: string } | { custom: string })[];
			/**
			 * Not on the website, in its search or in its lists: owner or debug commands.
			 * `help` still shows the page in Discord, without a link.
			 */
			hidden?: true;
			/** why the command has no example: the website build requires one otherwise */
			noExamples?: string;
	  }
	/**
	 * No help page, only the slash description: for a slash-only command whose help is
	 * another page (its text form's). Needs `text: false`; its argument errors give only
	 * the reason (usageErrorText).
	 */
	| { page: false; description: string }
	/** a notice (notice()): no help page, nothing to document */
	| { notice: true };

export type CommandDef<A extends Args, R extends Requires = Requires> = {
	/** Lowercase words: `ip!<name>` and /<name> (up to three words for slash). */
	name: string;
	docs: CommandDocs<A>;
	/** In text order: text commands take them positionally. */
	args: A;
	/** with `guild`, `run` gets a GuildCtx (and so must the text command's, if it differs) */
	requires?: R;
	/**
	 * `requires`: where the text command's requirements differ from the slash command's.
	 * `ignoreRest`: words after the
	 * arguments are ignored instead of being a usage error.
	 */
	text?:
		false | { aliases?: string[]; requires?: Requires; ignoreRest?: true };
	/** `name`: where the slash command's words differ from the text command's */
	slash?: false | { name?: string };
	/**
	 * Where Discord offers the slash command (its integration_types and contexts). Left out:
	 * Discord's defaults (guild install; a command that requires a server is offered only
	 * in servers, slash.ts). Opting into user install or DMs needs a command without guild
	 * requirements (plans/framework.md 2.16): `command()` refuses `requires.guild`, `fun`,
	 * `runner`, `bot` and guild arguments, since a user-installed command can run where the
	 * bot isn't, and in DMs; such a command runs there with `ctx.guild` undefined.
	 */
	install?: Install;
	/** the slash command's name (its last word) and description in other languages */
	localizations?: Localizations;
	run(ctx: CtxFor<R>, args: ArgValues<A>): Response | Promise<Response>;
};

export type Install = {
	integrationTypes: ("guild" | "user")[];
	/** guild; botDm: the bot's DM; privateChannel: other DMs and group DMs */
	contexts: ("guild" | "botDm" | "privateChannel")[];
};

export type Localizations = {
	[locale in d.Locale]?: { name?: string; description?: string };
};

export type Command = Required<
	Pick<CommandDef<Args>, "name" | "docs" | "args" | "requires">
> &
	Pick<CommandDef<Args>, "install" | "localizations"> & {
		textNames: string[];
		/** what the text command requires: `requires` unless `text.requires` says otherwise */
		textRequires: Requires;
		/** words left after the text command's arguments are ignored */
		textIgnoresRest: boolean;
		/** the slash command's words, or undefined without a slash form */
		slashPath: string[] | undefined;
		run(
			ctx: Ctx,
			args: { [name: string]: unknown },
		): Response | Promise<Response>;
	};

const NAME = /^[a-z0-9_-]+( [a-z0-9_-]+)*$/;

export function command<A extends Args, const R extends Requires = Requires>(
	def: CommandDef<A, R>,
): Command {
	if (!NAME.test(def.name)) throw new Error("bad command name: " + def.name);
	if ("page" in def.docs && def.text !== false)
		throw new Error(
			`${def.name}: a command without a help page needs text: false`,
		);
	if (
		"notice" in def.docs &&
		(def.slash !== false || Object.keys(def.args).length)
	)
		throw new Error(`${def.name}: a notice has no slash form or arguments`);
	const requires: Requires = def.requires ?? {};
	const textRequires = (def.text && def.text.requires) || requires;
	if (requires.guild && !textRequires.guild)
		throw new Error(`${def.name}: text.requires must keep guild`);
	const argList = Object.entries(def.args);
	if (
		(!requires.guild || !textRequires.guild) &&
		argList.some(([, a]) => a.inGuild)
	)
		throw new Error(`${def.name}: its arguments need requires.guild`);
	argList.forEach(([name, a], i) => {
		// text takes arguments in order and `words` takes the rest; slash names each one
		if (
			a.kind === "words" &&
			i !== argList.length - 1 &&
			def.text !== false
		)
			throw new Error(`${def.name}: ${name} (words) must be last`);
		const optionalBefore = argList
			.slice(0, i)
			.some(([, b]) => !b.option().required);
		if (optionalBefore && a.option().required)
			throw new Error(
				`${def.name}: ${name} comes after an optional argument`,
			);
	});
	if (def.install) checkInstall(def, requires, textRequires);
	if (def.text !== false && argList.some(([, a]) => a.kind === "attachment"))
		throw new Error(
			`${def.name}: an attachment argument needs text: false`,
		);
	if (def.slash !== false && argList.some(([, a]) => a.kind === "tagged"))
		throw new Error(`${def.name}: a tagged argument needs slash: false`);
	const slashPath =
		def.slash === false
			? undefined
			: (def.slash?.name ?? def.name).split(" ");
	if (slashPath && slashPath.length > 3)
		throw new Error(`${def.name}: a slash command has at most three words`);
	return {
		name: def.name,
		docs: def.docs,
		args: def.args,
		requires,
		textRequires,
		textNames:
			def.text === false ? [] : [def.name, ...(def.text?.aliases ?? [])],
		textIgnoresRest: (def.text && def.text.ignoreRest) ?? false,
		slashPath,
		...(def.install && { install: def.install }),
		...(def.localizations && { localizations: def.localizations }),
		// checkRequires has refused a ctx without a guild if `requires.guild`
		run: (ctx, args) => def.run(ctx as CtxFor<R>, args as ArgValues<A>),
	};
}

/**
 * A text command that only answers: an old command's name that now says what replaced it
 * or why it's gone. It has no help page or slash form, and ignores what follows its name.
 */
export function notice(
	name: string,
	answer: (ctx: Ctx) => Response | Promise<Response>,
): Command {
	return command({
		name,
		docs: { notice: true },
		args: {},
		slash: false,
		text: { ignoreRest: true },
		run: answer,
	});
}

/** Whether Discord may run the command in DMs or in servers the bot isn't in. */
export function runsOutsideBotGuilds(install: Install): boolean {
	return (
		install.integrationTypes.includes("user") ||
		install.contexts.some((c) => c !== "guild")
	);
}

/**
 * A command offered by user install or in DMs can run where the guild's state and the
 * bot's permissions are unknown, so it can't declare checks that need them: refused here
 * rather than skipped there.
 */
function checkInstall(def: CommandDef<Args>, ...requires: Requires[]): void {
	if (!runsOutsideBotGuilds(def.install!)) return;
	for (const r of requires) {
		const guildOnly = (["guild", "fun", "runner", "bot"] as const).filter(
			(k) => r[k] !== undefined,
		);
		if (guildOnly.length)
			throw new Error(
				`${def.name}: a command offered by user install or in DMs can't require ${guildOnly.join(", ")}`,
			);
	}
	const guildArgs = Object.entries(def.args).filter(([, a]) => a.inGuild);
	if (guildArgs.length)
		throw new Error(
			`${def.name}: a command offered by user install or in DMs can't take guild arguments (${guildArgs.map(([n]) => n).join(", ")})`,
		);
}

/** How running a command went, for the surface to answer. */
type Outcome =
	| { kind: "denied"; text: Text }
	/** `error` undefined: words left over after the last argument */
	| { kind: "usage"; error: ArgError | undefined }
	| { kind: "response"; response: Response };

/**
 * The same on every surface: `requires` (checked before the arguments are read),
 * the arguments, the bot's permissions in a channel argument, then `run`.
 */
export async function runCommand(
	cmd: Command,
	ctx: Ctx,
	ownerIds: readonly string[],
	readArgs: () =>
		{ args: { [name: string]: unknown } } | { error: ArgError | undefined },
): Promise<Outcome> {
	const requires = ctx.surface === "text" ? cmd.textRequires : cmd.requires;
	const { bot, ...beforeArgs } = requires;
	const inArg = bot && "in" in bot ? { bot } : undefined;
	const early = await checkRequires(inArg ? beforeArgs : requires, ctx, {
		ownerIds,
		command: cmd,
	});
	if (early) return { kind: "denied", text: early };
	const read = readArgs();
	if ("error" in read) return { kind: "usage", error: read.error };
	const args = await resolveArgs(cmd.args, read.args, ctx);
	if (args instanceof ArgError) return { kind: "usage", error: args };
	if (inArg) {
		const late = await checkRequires(inArg, ctx, {
			ownerIds,
			command: cmd,
			args,
		});
		if (late) return { kind: "denied", text: late };
	}
	return {
		kind: "response",
		response: await handlerResponse(() => cmd.run(ctx, args)),
	};
}

/** A description for a slash command group (`/<name> …`), which Discord requires. */
export type SlashGroup = { slashGroup: string; description: string };

export function slashGroup(name: string, description: string): SlashGroup {
	return { slashGroup: name, description };
}
