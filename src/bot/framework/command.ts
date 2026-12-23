// Commands. One definition gives the text command, the slash command, the docs page and
// the usage counter's names; `run` serves both forms.

import type { Localized, LocalizedPlain, PlainLike } from "./i18n";
import type { AnyArg, Arg, ArgError } from "./args/core";
import type { Ctx, CtxFor } from "./context";
import type { Text } from "./markup";
import { checkRequires, type Requires } from "./requires";
import { handlerResponse, type Response } from "./response";

export type Args = { [name: string]: AnyArg };
type ArgValues<A extends Args> = {
	[K in keyof A]: A[K] extends Arg<infer T> ? T : never;
};

/**
 * How the usage line shows an argument, where its key and whether it's required don't say
 * it: its placeholder (`label`; several where one argument reads as more than one), whether
 * it's shown as optional, or `hidden`. A string is the label.
 */
type ArgDocs =
	| LocalizedPlain
	| {
			label?: LocalizedPlain | ArgLabels;
			optional?: boolean;
			hidden?: true;
	  };

/** several placeholders for one argument */
type ArgLabels = Localized<readonly PlainLike[]> | readonly PlainLike[];

/**
 * What a command's docs say (src/bot/framework/docs/registry.ts CommandText), from the
 * catalog: each text in the locale it's shown in.
 */
type CommandTextDef = {
	description: LocalizedPlain;
	extendedDescription?: LocalizedPlain;
	/**
	 * what a member types to use it, without the prefix, in docs text ("purge 4"); what
	 * the bot answers is shown by the example flows (demo/flows/examples/), recorded on the bot
	 */
	examples: Localized<readonly PlainLike[]> | readonly PlainLike[];
	/**
	 * Not on the website, in its search or in its lists: owner or debug commands.
	 * `help` still shows the page in Discord, without a link.
	 */
	hidden?: true;
	/** why the command has no example (for whoever builds the website, not users) */
	noExamples?: string;
};

export type CommandDocs<A extends Args = Args> =
	| (CommandTextDef & {
			/** default: /help/ and the name with / for spaces */
			path?: string;
			/**
			 * The usage line is the name and each argument's placeholder: its key (`_` as a
			 * space), <required> or [optional] as the argument is. These change that.
			 */
			args?: { readonly [K in keyof A]?: ArgDocs };
			/**
			 * The slash description, where `description` is over Discord's 100 characters
			 * and would be cut off in the command list
			 */
			slashDescription?: LocalizedPlain;
	  })
	/**
	 * No help page, only the slash description: for a slash-only command whose help is
	 * another page (its text form's). Needs `text: false`; its argument errors give only
	 * the reason (usageErrorText).
	 */
	| { page: false; description: LocalizedPlain }
	/**
	 * a notice (notice()): no help page, nothing to document; `area`: the settings area its
	 * answer opens (checked against the features' areas at startup)
	 */
	| { notice: true; area?: string };

/**
 * The help entry of a test, debug or owner command: its path and one line, with no
 * examples, hidden from the website and the help menu. A hidden command with more to say
 * (a removed command's notice, a hidden page with examples) writes `hidden: true` in its
 * own docs instead.
 */
export const hiddenDocs = (path: string, description: LocalizedPlain) => ({
	path,
	description,
	examples: [],
	hidden: true as const,
});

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
	run(ctx: CtxFor<R>, args: ArgValues<A>): Response | Promise<Response>;
};

export type Install = {
	integrationTypes: ("guild" | "user")[];
	/** guild; botDm: the bot's DM; privateChannel: other DMs and group DMs */
	contexts: ("guild" | "botDm" | "privateChannel")[];
};

export type Command = Required<
	Pick<CommandDef<Args>, "name" | "docs" | "args" | "requires">
> &
	Pick<CommandDef<Args>, "install"> & {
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
	checkDocs(def);
	const requires: Requires = def.requires ?? {};
	const textRequires = (def.text && def.text.requires) || requires;
	if (requires.guild && !textRequires.guild)
		throw new Error(`${def.name}: text.requires must keep guild`);
	checkArgs(def, requires, textRequires);
	if (def.install) checkInstall(def, requires, textRequires);
	const slashPath = checkSurfaces(def);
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
		// checkRequires has refused a ctx without a guild if `requires.guild`
		run: (ctx, args) => def.run(ctx as CtxFor<R>, args as ArgValues<A>),
	};
}

/** A help page means no text form; a notice means no slash form and no arguments. */
function checkDocs(def: CommandDef<Args>): void {
	if ("page" in def.docs && def.text !== false)
		throw new Error(
			`${def.name}: a command without a help page needs text: false`,
		);
	if (
		"notice" in def.docs &&
		(def.slash !== false || Object.keys(def.args).length)
	)
		throw new Error(`${def.name}: a notice has no slash form or arguments`);
}

/**
 * Arguments that read the guild need a guild on both surfaces; text takes arguments in
 * order, so one that takes the rest is last, and required ones come before optional ones.
 */
function checkArgs(
	def: CommandDef<Args>,
	requires: Requires,
	textRequires: Requires,
): void {
	const argList = Object.entries(def.args);
	if (
		(!requires.guild || !textRequires.guild) &&
		argList.some(([, a]) => a.inGuild)
	)
		throw new Error(`${def.name}: its arguments need requires.guild`);
	argList.forEach(([name, a], i) => {
		// text takes arguments in order and one that takes the rest ends them; slash names each
		if (a.takesRest && i !== argList.length - 1 && def.text !== false)
			throw new Error(
				`${def.name}: ${name} takes the rest, so it must be last`,
			);
		const optionalBefore = argList.slice(0, i).some(([, b]) => b.optional);
		if (optionalBefore && !a.optional)
			throw new Error(
				`${def.name}: ${name} comes after an optional argument`,
			);
	});
}

/**
 * The arguments each surface can't take (attachments in text, tagged words in slash), and
 * the slash command's words: undefined without a slash form, at most three.
 */
function checkSurfaces(def: CommandDef<Args>): string[] | undefined {
	const argList = Object.values(def.args);
	if (def.text !== false && argList.some((a) => a.kind === "attachment"))
		throw new Error(
			`${def.name}: an attachment argument needs text: false`,
		);
	if (def.slash !== false && argList.some((a) => a.kind === "tagged"))
		throw new Error(`${def.name}: a tagged argument needs slash: false`);
	if (def.slash !== false && def.requires?.textOnly)
		throw new Error(
			`${def.name}: requires.textOnly needs slash: false (text.requires for the text command alone)`,
		);
	const slashPath =
		def.slash === false
			? undefined
			: (def.slash?.name ?? def.name).split(" ");
	if (slashPath && slashPath.length > 3)
		throw new Error(`${def.name}: a slash command has at most three words`);
	return slashPath;
}

/**
 * A text command that only answers: an old command's name that now says what replaced it
 * or why it's gone. It has no help page or slash form, and ignores what follows its name.
 */
export function notice(
	name: string,
	answer: (ctx: Ctx) => Response | Promise<Response>,
	/** the settings area (SettingsArea.id) the answer's Open button opens */
	area?: string,
): Command {
	return command({
		name,
		docs: { notice: true, ...(area !== undefined && { area }) },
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
/** What reading the arguments gave: their values, an error, or (text) words left over. */
type ReadArgs =
	| { args: { [name: string]: unknown } }
	| { error: ArgError }
	| { leftover: true };

/** A command's outcome; "leftover" only where reading the arguments can leave words over. */
type Outcome<R extends ReadArgs> =
	| { kind: "denied"; text: Text }
	| { kind: "usage"; error: ArgError }
	| { kind: "response"; response: Response }
	| ([Extract<R, { leftover: true }>] extends [never]
			? never
			: { kind: "leftover" });

/**
 * The same on every surface: `requires` (checked before the arguments are read),
 * the arguments, the bot's permissions in a channel argument, then `run`.
 */
export async function runCommand<R extends ReadArgs>(
	cmd: Command,
	ctx: Ctx,
	ownerIds: readonly string[],
	readArgs: () => R,
): Promise<Outcome<R>> {
	const requires = ctx.surface === "text" ? cmd.textRequires : cmd.requires;
	const { bot, ...beforeArgs } = requires;
	const inArg = bot && "in" in bot ? { bot } : undefined;
	const early = await checkRequires(inArg ? beforeArgs : requires, ctx, {
		ownerIds,
		command: cmd,
	});
	if (early) return { kind: "denied", text: early };
	const read: ReadArgs = readArgs();
	// only a reader that can leave words over returns it (Outcome<R>)
	if ("leftover" in read) return { kind: "leftover" } as Outcome<R>;
	if ("error" in read) return { kind: "usage", error: read.error };
	const args = read.args;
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
export type SlashGroup = { slashGroup: string; description: LocalizedPlain };

export function slashGroup(
	name: string,
	description: LocalizedPlain,
): SlashGroup {
	return { slashGroup: name, description };
}
