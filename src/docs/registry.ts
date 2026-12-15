// The docs pages (DG markup): every command's help page, the topic pages and the error
// pages, registered while the bot starts (src/bot/framework/runtime.ts, which then closes
// registration). Help, argument errors and the website (src/docs/sitegen.ts, which
// src/bot/run.ts runs with --gen-docs) read them.

import { nullProto } from "../lib/safekeys";
import { confirmMarkup } from "./markup/functions";
import { log } from "../observability/log";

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
/** {Perm|runner|…}: what the person using the command needs (src/docs/slashforms.ts words them) */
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
export type ErrorData = {
	overview: string;
	detail: string;
	mainPath: string;
};
let canModifyGlobalValues = true;
// null-prototype: these are looked up by user text (e.g. `ip!help constructor`)
export const globalDocs: { [key: string]: PageData & { path: string } } =
	nullProto();
/** The structured help of each text command, by docs path (the website's command pages are built from it). */
export const globalCommandHelp: {
	[docsPath: string]: { name: string; help: HelpData };
} = nullProto();

/**
 * A command's help page by each of its text names (aliases too) and its name;
 * src/bot/framework/runtime.ts fills it.
 */
export const frameworkCommandDocsPaths = new Map<string, string>();

/** Slash-only commands documented on another page (`docs: { page: false }`), by name. */
export const pagelessCommands = new Set<string>();

/** A command's help page by its name or an alias. */
export function commandDocsPath(name: string): string | undefined {
	return frameworkCommandDocsPaths.get(name.toLowerCase());
}

/** A docs page's path on interpunct.info ("/help/removed/channels spacing" → "/help/removed/channels-spacing"). */
export function docsURLPath(docsPath: string): string {
	return docsPath.replace(/ /g, "-");
}
/** A docs page's full URL, for links the bot sends. */
export function docsURL(docsPath: string): string {
	return "https://interpunct.info" + docsURLPath(docsPath);
}

export type PageData = {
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
	/** an error page (addErrorDocsPage): what argument errors link to, not a topic to look for */
	error?: true;
	/**
	 * Not generated on the website, so nothing links to it: help in Discord still shows
	 * it (removed-command notices, owner and debug commands).
	 */
	hidden?: boolean;
};

/** Every page is registered (src/bot/framework/runtime.ts): adding one later throws. */
export function closeDocsRegistration(): void {
	log.info("All docs pages loaded", {
		docs: Object.entries(globalDocs).length,
	});
	canModifyGlobalValues = false;
}

const developmentMode = process.env.NODE_ENV !== "production";

function addDocsPage(docsPath: string, page: PageData): void {
	if (!canModifyGlobalValues)
		throw new Error("Time to add global commands is over!");

	if (docsPath.toLowerCase() !== docsPath)
		throw new Error("Docs path must be lowercase");
	if (!docsPath.startsWith("/"))
		throw new Error("Docs path must start with /");
	if (docsPath.endsWith("/"))
		throw new Error("Docs path must not end with /");
	if (globalDocs[docsPath])
		throw new Error("Docs path must be unique. " + docsPath);

	if (developmentMode) {
		// process.stdout.write("  docs..."); // \r  Loaded docs: \u001b[0K\n
		confirmMarkup(page.body);
		if (page.more !== undefined) confirmMarkup(page.more);
		confirmMarkup(page.summaries.title);
		confirmMarkup(page.summaries.usage);
		confirmMarkup(page.summaries.description);
	}

	globalDocs[docsPath] = { ...page, path: docsPath };
}

export function addHelpDocsPage(
	docsPath: string,
	help: HelpData & { title: string },
): void {
	if (!docsPath.startsWith("/help/"))
		throw new Error("Docs path must start with /help/");
	const permlist: string[] = [];
	(help.perms.runner || []).forEach((runnerperm) =>
		permlist.push("{Perm|runner|" + runnerperm + "}"),
	);
	(help.perms.bot || []).forEach((botperm) =>
		permlist.push("{Perm|bot|" + botperm + "}"),
	);
	// if(help.perms.fun) permlist.push("")
	addDocsPage(docsPath, {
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
	});
}

export function addErrorDocsPage(docsPath: string, error: ErrorData): void {
	addDocsPage(docsPath, {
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
	});
}

export function addDocsWebPage(
	docsPath: string,
	title: string,
	summary: string,
	body: string,
	opts: { hidden?: boolean; more?: string; panel?: string } = {},
): void {
	addDocsPage(docsPath, {
		body: body,
		...(opts.more !== undefined && { more: opts.more }),
		...(opts.panel !== undefined && { panel: opts.panel }),
		summaries: {
			title,
			usage: "no usage **error**?¿",
			description: summary,
		},
		...(opts.hidden && { hidden: true }),
	});
}
