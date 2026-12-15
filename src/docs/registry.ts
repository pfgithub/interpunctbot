// The docs: every command's help page, the topic pages and the error pages (docs markup),
// and the commands they describe. The framework builds it once from its commands and the
// features' pages (src/bot/framework/runtime.ts createDocs) and passes it to what reads
// it: help, argument errors, the slash descriptions and the website (src/docs/sitegen.ts).

import { env } from "../env";
import { log } from "../observability/log";
import { confirmMarkup } from "./markup/functions";

/** A command's help page, from its docs (src/bot/framework/docs.ts helpData). */
export type HelpData = {
	usage: string;
	description: string;
	extendedDescription?: string;
	examples: (
		{ custom?: undefined; in: string; out: string } | { custom: string }
	)[];
	/** not on the website (src/bot/framework/command.ts CommandDocs.hidden) */
	hidden?: boolean;
	/** why it has no example (src/docs/example-check.ts) */
	noExamples?: string;
	perms: {
		fun?: boolean;
		raw_message?: boolean;
		runner?: readonly DocsRunnerPermission[];
		bot?: readonly DocsBotPermission[];
	};
};
/** {Perm|runner|…}: what the person using the command needs (src/docs/slash-forms.ts words them) */
export type DocsRunnerPermission =
	| "manage_channels"
	| "manage_server"
	| "manage_emoji"
	| "manage_messages_thischannel"
	| "ban_members"
	| "dm_only"
	| "bot_owner";
/** {Perm|bot|…}: what the bot needs */
type DocsBotPermission =
	"manage_channels" | "manage_emoji" | "manage_messages" | "ban_members";
type ErrorData = {
	overview: string;
	detail: string;
	mainPath: string;
};

export type DocsPage = {
	path: string;
	summaries: {
		title: string;
		usage: string;
		description: string;
	};
	/** what help shows in Discord: a topic page's short part, or a command's whole page */
	body: string;
	/** a topic page's rest: on the website only, after `body` (src/bot/framework/feature.ts DocsPage) */
	more?: string;
	/** the settings area a topic page is about (src/bot/framework/feature.ts DocsPage) */
	panel?: string;
	/** an error page (errorPage): what argument errors link to, not a topic to look for */
	error?: true;
	/**
	 * Not generated on the website, so nothing links to it: help in Discord still shows
	 * it (removed-command notices, owner and debug commands).
	 */
	hidden?: boolean;
};

/** A command's argument, as the docs need it to show the command's slash form. */
export type DocsArg = {
	/** the slash option's name */
	key: string;
	/** the slash option's description */
	description: string;
	/** required in the slash command */
	required: boolean;
	/** only the text command takes it: the slash command has no such option */
	textOnly: boolean;
	/** in text it takes the rest of the message */
	takesRest: boolean;
};

/** A command, as the docs describe it (src/bot/framework/command.ts Command). */
export type DocsCommand = {
	name: string;
	/** its text names, aliases too; none for a slash-only command */
	textNames: readonly string[];
	/** the slash command's words; undefined without a slash form */
	slashPath: readonly string[] | undefined;
	/** in text order */
	args: readonly DocsArg[];
	/** its help page; undefined for a command documented on another page (`page: false`) */
	page: { path: string; help: HelpData } | undefined;
};

/** A docs page's path on interpunct.info ("/help/removed/channels spacing" → "/help/removed/channels-spacing"). */
export function docsURLPath(docsPath: string): string {
	return docsPath.replace(/ /g, "-");
}
/** A docs page's full URL, for links the bot sends. */
export function docsURL(docsPath: string): string {
	return "https://interpunct.info" + docsURLPath(docsPath);
}

/** Every page and command the docs know, looked up by path and by name. */
export class DocsRegistry {
	private readonly pageMap = new Map<string, DocsPage>();
	private readonly byName = new Map<string, DocsCommand>();
	private readonly bySlashName = new Map<string, DocsCommand>();
	private readonly byPath = new Map<string, DocsCommand>();
	private readonly bySlashPath = new Map<string, DocsCommand>();

	constructor(
		pages: readonly DocsPage[],
		readonly commands: readonly DocsCommand[],
	) {
		for (const page of pages) {
			const p = page.path;
			if (p.toLowerCase() !== p)
				throw new Error("Docs path must be lowercase: " + p);
			if (!p.startsWith("/"))
				throw new Error("Docs path must start with /: " + p);
			if (p.endsWith("/"))
				throw new Error("Docs path must not end with /: " + p);
			if (this.pageMap.has(p))
				throw new Error("Docs path must be unique: " + p);
			this.pageMap.set(p, page);
		}
		// a command documented on another page is found through that page's command
		for (const cmd of commands) {
			if (!cmd.page) continue;
			this.byPath.set(cmd.page.path, cmd);
			for (const name of [cmd.name, ...cmd.textNames])
				if (!this.byName.has(name)) this.byName.set(name, cmd);
			if (cmd.slashPath) {
				if (!this.bySlashName.has(cmd.name))
					this.bySlashName.set(cmd.name, cmd);
				this.bySlashPath.set(cmd.slashPath.join(" "), cmd);
			}
		}
		// outside production a page with an unknown function or wrong arguments stops the
		// bot at startup
		if (!env.production)
			for (const page of pages) {
				confirmMarkup(page.body);
				if (page.more !== undefined) confirmMarkup(page.more);
				confirmMarkup(page.summaries.title);
				confirmMarkup(page.summaries.usage);
				confirmMarkup(page.summaries.description);
			}
		log.info("All docs pages loaded", { docs: this.pageMap.size });
	}

	page(path: string): DocsPage | undefined {
		return this.pageMap.get(path);
	}

	/** Every page, in the order they were given. */
	pages(): IterableIterator<DocsPage> {
		return this.pageMap.values();
	}

	/** The command with a help page whose name or text alias is `name` (lower case). */
	command(name: string): DocsCommand | undefined {
		return this.byName.get(name.toLowerCase());
	}

	/** A command's help page by its name or an alias. */
	commandPath(name: string): string | undefined {
		return this.command(name)?.page?.path;
	}

	/** The command whose help page is `path`. */
	commandAt(path: string): DocsCommand | undefined {
		return this.byPath.get(path);
	}

	/** The slash command named `name` (its name, not its slash words), where there is one. */
	slashCommandNamed(name: string): DocsCommand | undefined {
		return this.bySlashName.get(name);
	}

	/** The command whose slash words are `words` ("ticket welcome"). */
	commandWithSlashPath(words: string): DocsCommand | undefined {
		return this.bySlashPath.get(words);
	}
}

/** A command's help page. */
export function helpPage(
	docsPath: string,
	help: HelpData & { title: string },
): DocsPage {
	if (!docsPath.startsWith("/help/"))
		throw new Error("Docs path must start with /help/: " + docsPath);
	const permlist: string[] = [];
	(help.perms.runner || []).forEach((runnerperm) =>
		permlist.push("{Perm|runner|" + runnerperm + "}"),
	);
	(help.perms.bot || []).forEach((botperm) =>
		permlist.push("{Perm|bot|" + botperm + "}"),
	);
	return {
		path: docsPath,
		body:
			"{Heading|" +
			help.title +
			"}\n" +
			"Usage: {Command|" +
			help.usage +
			"|" +
			docsPath +
			"}\n" +
			(permlist.length
				? "Permissions: " + permlist.join(" ") + "\n"
				: "") +
			"\n" +
			help.description +
			"\n\n" +
			(help.extendedDescription || "") +
			"\n\n" +
			help.examples
				.map(
					(ex) =>
						ex.custom ??
						`{ExampleUserMessage|${ex.in}}\n{ExampleBotMessage|${ex.out}}`,
				)
				.join("\n{Nothing}\n"),
		summaries: {
			title: docsPath.slice(docsPath.lastIndexOf("/") + 1),
			usage: "{Command|" + help.usage + "|" + docsPath + "}",
			description: help.description,
		},
		...(help.hidden && { hidden: true }),
	};
}

/** An error page: what an argument error links to. */
export function errorPage(docsPath: string, error: ErrorData): DocsPage {
	return {
		path: docsPath,
		body:
			`{Title|Error}\n${error.overview}\n\n${error.detail}` +
			"\n\nMore info: {LinkSummary|" +
			error.mainPath +
			"}",
		summaries: {
			title: docsPath.slice(docsPath.lastIndexOf("/") + 1),
			usage: "no usage **error**?¿",
			description:
				error.overview.trim() +
				"\n\nMore info: {LinkSummary|" +
				error.mainPath +
				"}",
		},
		error: true,
	};
}

/** A topic or guide page. */
export function webPage(
	docsPath: string,
	title: string,
	summary: string,
	body: string,
	opts: { hidden?: boolean; more?: string; panel?: string } = {},
): DocsPage {
	return {
		path: docsPath,
		body: body,
		...(opts.more !== undefined && { more: opts.more }),
		...(opts.panel !== undefined && { panel: opts.panel }),
		summaries: {
			title,
			usage: "no usage **error**?¿",
			description: summary,
		},
		...(opts.hidden && { hidden: true }),
	};
}
