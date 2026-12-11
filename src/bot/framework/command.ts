// Commands. One definition gives the text command, the slash command, the docs page and
// the usage counter's names; `run` serves both forms.

import type { Arg, ArgError } from "./args";
import type { Ctx } from "./context";
import type { ErrorStyle } from "./errors";
import type { Text } from "./message";
import { checkRequires, type Requires } from "./requires";
import { handlerResponse, type Response } from "./response";

type Args = { [name: string]: Arg<unknown> };
type ArgValues<A extends Args> = {
	[K in keyof A]: A[K] extends Arg<infer T> ? T : never;
};

export type CommandDocs =
	| {
			/** default: /help/ and the name with / for spaces */
			path?: string;
			/** DG markup, e.g. "autodelete add channel {Channel} {Duration}" */
			usage: string;
			description: string;
			extendedDescription?: string;
			examples: ({ in: string; out: string } | { custom: string })[];
	  }
	/**
	 * No help page, only the slash description: for a slash-only command whose help is
	 * another page (its text form's, still on the old router). Needs `text: false` and
	 * `errorStyle: "fancy"` (the "router" style's argument errors link the page).
	 */
	| { page: false; description: string };

export type CommandDef<A extends Args> = {
	/** Lowercase words: `ip!<name>` and /<name> (up to three words for slash). */
	name: string;
	docs: CommandDocs;
	/** In text order: text commands take them positionally. */
	args: A;
	requires?: Requires;
	errorStyle?: ErrorStyle;
	/**
	 * `requires`: where the text command checks something else than the slash command today
	 * (ports keep both until a deliberate, pinned change)
	 */
	text?: false | { aliases?: string[]; requires?: Requires };
	/** `name`: where the slash command's words differ from the text command's */
	slash?: false | { name?: string };
	run(ctx: Ctx, args: ArgValues<A>): Response | Promise<Response>;
};

export type Command = Required<
	Pick<CommandDef<Args>, "name" | "docs" | "args" | "requires" | "errorStyle">
> & {
	textNames: string[];
	/** what the text command requires: `requires` unless `text.requires` says otherwise */
	textRequires: Requires;
	/** the slash command's words, or undefined without a slash form */
	slashPath: string[] | undefined;
	run(
		ctx: Ctx,
		args: { [name: string]: unknown },
	): Response | Promise<Response>;
};

const NAME = /^[a-z0-9_-]+( [a-z0-9_-]+)*$/;

export function command<A extends Args>(def: CommandDef<A>): Command {
	if (!NAME.test(def.name)) throw new Error("bad command name: " + def.name);
	if (
		"page" in def.docs &&
		(def.text !== false || def.errorStyle !== "fancy")
	)
		throw new Error(
			`${def.name}: a command without a help page needs text: false and errorStyle: "fancy"`,
		);
	const requires = def.requires ?? {};
	const textRequires = (def.text && def.text.requires) || requires;
	const argList = Object.entries(def.args);
	if (
		(!requires.guild || !textRequires.guild) &&
		argList.some(([, a]) => a.inGuild)
	)
		throw new Error(`${def.name}: its arguments need requires.guild`);
	argList.forEach(([name, a], i) => {
		if (a.kind === "attachment" && def.text !== false)
			throw new Error(`${def.name}: ${name} (attachment) is slash only`);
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
		errorStyle: def.errorStyle ?? "router",
		textNames:
			def.text === false ? [] : [def.name, ...(def.text?.aliases ?? [])],
		slashPath,
		run: (ctx, args) => def.run(ctx, args as ArgValues<A>),
	};
}

/** How running a command went, for the surface to answer. */
type Outcome =
	| { kind: "denied"; text: Text }
	/** `error` undefined: words left over after the last argument */
	| { kind: "usage"; error: ArgError | undefined }
	| { kind: "response"; response: Response };

/**
 * The same on every surface: `requires` (the old router checks them before the arguments),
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
	});
	if (early) return { kind: "denied", text: early };
	const read = readArgs();
	if ("error" in read) return { kind: "usage", error: read.error };
	if (inArg) {
		const late = await checkRequires(inArg, ctx, {
			ownerIds,
			args: read.args,
		});
		if (late) return { kind: "denied", text: late };
	}
	return {
		kind: "response",
		response: await handlerResponse(() => cmd.run(ctx, read.args)),
	};
}

/** A description for a slash command group (`/<name> …`), which Discord requires. */
export type SlashGroup = { slashGroup: string; description: string };

export function slashGroup(name: string, description: string): SlashGroup {
	return { slashGroup: name, description };
}
