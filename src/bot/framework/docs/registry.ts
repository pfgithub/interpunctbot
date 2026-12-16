// The docs: every command's help page, the topic pages and the error pages (docs markup),
// and the commands they describe. The framework builds it once from its commands and the
// features' pages (src/bot/framework/runtime.ts createDocs) and passes it to what reads
// it: help, argument errors, the slash descriptions and the website (src/bot/site/sitegen.ts).

import { logger } from "../../../observability/log";
import { confirmMarkup } from "./markup/functions";
import { renderMarkup } from "./markup/parse";
import type { Catalog } from "../i18n";
import { plainOf } from "../i18n";

const log = logger("docs");

/** What a command's docs say, as written in the command (src/bot/framework/command.ts CommandDocs). */
type CommandText = {
	description: string;
	extendedDescription?: string;
	/**
	 * what a member types to use it, without the prefix, in docs markup ("purge 4"); what
	 * the bot answers is shown by the example flows (demo/flows/examples/), recorded on the bot
	 */
	examples: readonly string[];
	/**
	 * Not on the website, in its search or in its lists: owner or debug commands.
	 * `help` still shows the page in Discord, without a link.
	 */
	hidden?: true;
	/** why the command has no example: the website build requires one otherwise */
	noExamples?: string;
};

/** A command's help page: its docs, and what the framework works out from the command. */
export type CommandPage = {
	path: string;
	docs: CommandText;
	/** the usage line in docs markup (src/bot/framework/docs/command-docs.ts usageOf) */
	usage: string;
	perms: {
		fun?: boolean;
		/** text command only */
		textOnly?: boolean;
		/** the permissions it needs, in words (src/bot/framework/requires.ts requirementsInWords) */
		needs: readonly string[];
	};
};
/**
 * The most leading words of `text` that `lookup` finds (`purge 5` finds `purge`), what it
 * found and the words after them.
 */
export function longestLeadingWords<T>(
	text: string,
	lookup: (words: string) => T | undefined,
): { found: T; rest: string } | undefined {
	const words = text.trim().split(/\s+/);
	for (let n = words.length; n > 0; n--) {
		const found = lookup(words.slice(0, n).join(" "));
		if (found !== undefined)
			return { found, rest: words.slice(n).join(" ") };
	}
	return undefined;
}

/** An error page's text (framework/feature.ts DocsPage's `error`). */
export type ErrorPageText = {
	overview: string;
	detail: string;
	mainPath: string;
};

export type RegisteredPage = {
	path: string;
	summaries: {
		title: string;
		/** a command page's usage line; other pages have none */
		usage?: string;
		description: string;
	};
	/** what help shows in Discord: a topic page's short part, or a command's whole page */
	body: string;
	/** a topic page's rest: on the website only, after `body` (src/bot/framework/feature.ts DocsPage) */
	more?: string;
	/** the settings area a topic page is about (src/bot/framework/feature.ts DocsPage) */
	panel?: string;
	/** an error page (errorDocsPage): what argument errors link to, not a topic to look for */
	error?: true;
	/** an error page's overview: its description without the "More info" link */
	overview?: string;
	/**
	 * Not generated on the website, so nothing links to it: help in Discord still shows
	 * it (owner and debug commands).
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
	page: CommandPage | undefined;
};

/**
 * The page help shows for a path it doesn't know. Not on the website, which has its own
 * 404 page, or in the help index.
 */
export const NOT_FOUND_PAGE = "/404";

/** A docs page's full URL, for links the bot sends. */
export function docsUrl(docsPath: string): string {
	return "https://interpunct.info" + docsPath;
}

/** Every page and command the docs know, looked up by path and by name. */
export class DocsRegistry {
	private readonly pageMap = new Map<string, RegisteredPage>();
	private readonly byName = new Map<string, DocsCommand>();
	private readonly bySlashName = new Map<string, DocsCommand>();
	private readonly byPath = new Map<string, DocsCommand>();
	private readonly bySlashPath = new Map<string, DocsCommand>();

	constructor(
		/** the docs' locale: the words the renderers write themselves (docs/markup/) */
		readonly t: Catalog,
		pages: readonly RegisteredPage[],
		readonly commands: readonly DocsCommand[],
		/** the settings areas a page can be about (RegisteredPage.panel), by id */
		private readonly settingsAreas: readonly {
			id: string;
			name: string;
		}[] = [],
	) {
		for (const page of pages) {
			const p = page.path;
			// the path is the page's address on the website as it is
			if (!/^[a-z0-9/_-]+$/.test(p))
				throw new Error(
					"Docs path must be lowercase letters, digits, / _ and -: " +
						p,
				);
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
			if (!this.byName.has(cmd.name)) this.byName.set(cmd.name, cmd);
			if (cmd.slashPath) {
				if (!this.bySlashName.has(cmd.name))
					this.bySlashName.set(cmd.name, cmd);
				this.bySlashPath.set(cmd.slashPath.join(" "), cmd);
			}
		}
		// an alias names a command only where no command has it as its own name
		for (const cmd of commands)
			if (cmd.page)
				for (const name of cmd.textNames)
					if (!this.byName.has(name)) this.byName.set(name, cmd);
		log.info("pages registered", { pages: this.pageMap.size });
	}

	/**
	 * Throws if a page's markup calls an unknown function or calls one wrongly, or refers
	 * to a page or command that doesn't exist. The bot checks outside production
	 * (framework/runtime.ts createDocs), and the website build always does (sitegen.ts).
	 */
	check(): void {
		const problems: string[] = [];
		for (const page of this.pageMap.values())
			for (const markup of [
				page.body,
				page.more ?? "",
				page.summaries.title,
				page.summaries.usage ?? "",
				page.summaries.description,
			]) {
				confirmMarkup(markup);
				for (const problem of this.missingReferences(markup))
					problems.push(`${page.path}: ${problem}`);
			}
		if (problems.length)
			throw new Error(
				"docs refer to what doesn't exist:\n" + problems.join("\n"),
			);
	}

	/** The pages and commands `markup` refers to that don't exist, one line each. */
	private missingReferences(markup: string): string[] {
		const missing: string[] = [];
		renderMarkup(markup, {
			text: () => "",
			call: (fn, args) => {
				const first = args[0]?.raw ?? "";
				if (
					(fn === "LinkDocs" || fn === "LinkSummary") &&
					!this.page(first)
				)
					missing.push(`links to a missing page ${first}`);
				if (
					fn === "CmdSummary" &&
					this.commandPath(first) === undefined
				)
					missing.push(
						`summarises a command with no page "${first}"`,
					);
				if (fn === "Command" && !this.namesCommand(first))
					missing.push(
						`refers to a command that doesn't exist "${first}"`,
					);
				return "";
			},
		});
		return missing;
	}

	/** Whether `text`'s leading words (`purge 5`) are a command's name. */
	private namesCommand(text: string): boolean {
		return longestLeadingWords(text, (w) => this.command(w)) !== undefined;
	}

	/** The name of the settings area with this id ("Tickets"), if there is one. */
	settingsAreaName(id: string): string | undefined {
		return this.settingsAreas.find((a) => a.id === id)?.name;
	}

	page(path: string): RegisteredPage | undefined {
		return this.pageMap.get(path);
	}

	/** Every page, in the order they were given. */
	pages(): IterableIterator<RegisteredPage> {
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
	page: CommandPage,
	title: string,
	t: Catalog,
): RegisteredPage {
	const { path: docsPath, docs } = page;
	if (!docsPath.startsWith("/help/"))
		throw new Error("Docs path must start with /help/: " + docsPath);
	const permlist = page.perms.needs;
	const usage = "{Command|" + page.usage + "|" + docsPath + "}";
	return {
		path: docsPath,
		body:
			"{Heading|" +
			title +
			"}\n" +
			plainOf(t.framework.docs.usage(usage)) +
			"\n" +
			(permlist.length
				? plainOf(t.framework.docs.permissions(permlist.join(" "))) +
					"\n"
				: "") +
			"\n" +
			docs.description +
			"\n\n" +
			(docs.extendedDescription || "") +
			"\n\n" +
			docs.examples.map((ex) => `{ExampleUserMessage|${ex}}`).join("\n"),
		summaries: {
			title,
			usage,
			description: docs.description,
		},
		...(docs.hidden && { hidden: true }),
	};
}

/** An error page: what an argument error links to. */
export function errorDocsPage(
	docsPath: string,
	error: ErrorPageText,
	t: Catalog,
): RegisteredPage {
	const moreInfo =
		"\n\n" + plainOf(t.framework.docs.moreInfo(error.mainPath));
	const overview = error.overview.trim();
	return {
		path: docsPath,
		body:
			`${plainOf(t.framework.docs.errorTitle)}\n${error.overview}\n\n${error.detail}` +
			moreInfo,
		summaries: {
			title: docsPath.slice(docsPath.lastIndexOf("/") + 1),
			description: overview + moreInfo,
		},
		error: true,
		overview,
	};
}

/** A topic or guide page. */
export function topicDocsPage(page: {
	path: string;
	title: string;
	summary: string;
	short: string;
	hidden?: boolean;
	more?: string;
	panel?: string;
}): RegisteredPage {
	return {
		path: page.path,
		body: page.short,
		...(page.more !== undefined && { more: page.more }),
		...(page.panel !== undefined && { panel: page.panel }),
		summaries: {
			title: page.title,
			description: page.summary,
		},
		...(page.hidden && { hidden: true }),
	};
}
