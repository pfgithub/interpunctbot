// The docs: every command's help page, the topic pages and the error pages (docs texts:
// Discord markdown with helper calls, docs/helpers.ts),
// and the commands they describe. The framework builds it once from its commands and the
// features' pages (src/bot/framework/runtime.ts createDocs) and passes it to what reads
// it: help, argument errors, the slash descriptions and the website (src/bot/site/sitegen.ts).

import { logger } from "../../../observability/log";
import { Plain, type Catalog } from "../i18n";
import { callProblems, docsCall, docsSeq, type DocsText } from "./text";

const log = logger("docs");

/** What a command's docs say, as written in the command (src/bot/framework/command.ts CommandDocs). */
type CommandText = {
	description: DocsText;
	extendedDescription?: DocsText;
	/**
	 * what a member types to use it, without the prefix ("purge 4"); what the bot answers
	 * is shown by the example flows (demo/flows/examples/), recorded on the bot
	 */
	examples: readonly DocsText[];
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
	/** the usage line: the command's name and its arguments (command-docs.ts usageOf) */
	usage: DocsText;
	perms: {
		fun?: boolean;
		/** text command only */
		textOnly?: boolean;
		/** the permissions it needs, in words (src/bot/framework/requires.ts requirementsInWords) */
		needs: readonly DocsText[];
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
	overview: DocsText;
	detail: DocsText;
	mainPath: string;
};

export type RegisteredPage = {
	path: string;
	summaries: {
		title: DocsText;
		/** a command page's usage line; other pages have none */
		usage?: DocsText;
		description: DocsText;
	};
	/** what help shows in Discord: a topic page's short part, or a command's whole page */
	body: DocsText;
	/** a topic page's rest: on the website only, after `body` (src/bot/framework/feature.ts DocsPage) */
	more?: DocsText;
	/** the settings area a topic page is about (src/bot/framework/feature.ts DocsPage) */
	panel?: string;
	/** an error page (errorDocsPage): what argument errors link to, not a topic to look for */
	error?: true;
	/** an error page's overview: its description without the "More info" link */
	overview?: DocsText;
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
	/** the slash option's description; a text-only argument or command may have none */
	description?: DocsText;
	/** required in the slash command */
	required: boolean;
	/** only the text command takes it: the slash command has no such option */
	textOnly: boolean;
	/** in text it takes the rest of the message */
	takesRest: boolean;
	/** the argument's kind ("duration", "channel"…): how many words it takes in text */
	kind?: string;
	/** in text it starts with this word: a flag is the word alone, others come after it */
	keyword?: string;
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
		/** the docs' locale: the words the helpers write themselves (docs/helpers.ts) */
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
	 * Throws if a page's text calls a helper wrongly, or refers to a page or command that
	 * doesn't exist. The bot checks outside production (framework/runtime.ts createDocs),
	 * and the website build always does (sitegen.ts).
	 */
	check(): void {
		const problems: string[] = [];
		for (const page of this.pageMap.values())
			for (const text of [
				page.body,
				page.more,
				page.summaries.title,
				page.summaries.usage,
				page.summaries.description,
			])
				if (text)
					for (const problem of callProblems(this, text))
						problems.push(`${page.path}: ${problem}`);
		if (problems.length)
			throw new Error(
				"docs call a helper wrongly or refer to what doesn't exist:\n" +
					problems.join("\n"),
			);
	}

	/** Whether `text`'s leading words (`purge 5`) are a command's name. */
	namesCommand(text: string): boolean {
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
	const words = t.framework.docs;
	const needs = page.perms.needs;
	const usage = docsCall("Command", page.usage, docsPath);
	const parts: (string | DocsText)[] = [
		"### " + title + "\n",
		words.usage(new Plain(usage)).node,
		"\n",
	];
	if (needs.length)
		parts.push(
			words.permissions(
				new Plain(
					docsSeq(...needs.flatMap((n, i) => (i ? [" ", n] : [n]))),
				),
			).node,
			"\n",
		);
	parts.push("\n", docs.description);
	if (docs.extendedDescription) parts.push("\n\n", docs.extendedDescription);
	if (docs.examples.length)
		parts.push(
			"\n\n",
			words.examplesHeading.node,
			"\n",
			...docs.examples.flatMap((ex, i) => [
				...(i ? ["\n"] : []),
				docsCall("Example", ex),
			]),
		);
	return {
		path: docsPath,
		body: docsSeq(...parts),
		summaries: {
			title: docsSeq(title),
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
	const moreInfo = docsSeq(
		"\n\n",
		t.framework.docs.moreInfo(error.mainPath).node,
	);
	return {
		path: docsPath,
		// titled by the error itself, as it's said
		body: docsSeq("## ", error.overview, "\n", error.detail, moreInfo),
		summaries: {
			// the error as the bot says it: what someone who got it looks for
			title: error.overview,
			description: docsSeq(error.overview, moreInfo),
		},
		error: true,
		overview: error.overview,
	};
}

/** A topic or guide page. */
export function topicDocsPage(page: {
	path: string;
	title: DocsText;
	summary: DocsText;
	short: DocsText;
	hidden?: boolean;
	more?: DocsText;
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
