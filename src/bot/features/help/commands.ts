// help, about and invite. Help opens its panel (panel.ts) on any docs page: a path ("/arg/role"), a topic or
// command by its words ("ticket welcome" → /help/ticket/welcome), or a command by any of
// its names, in the syntax of the form it was asked in.

import {
	arg,
	command,
	docsUrl,
	fail,
	raw,
	renderDocs,
	reply,
	type Ctx,
} from "../../framework";
import { HELP_HOME, openHelp } from "./panel";
import { truncate } from "../../../lib/text";

const NOT_FOUND = "/errors/help-path-not-found";

/** The docs page for what was asked; undefined if there is none. */
function findPage(ctx: Ctx, asked: string): string | undefined {
	const candidates = [
		asked || "/help",
		"/help/" + asked.split(" ").join("/"),
		ctx.docs.commandPath(asked.toLowerCase()),
	];
	return candidates.find(
		(path) => path !== undefined && ctx.docs.body(path) !== undefined,
	);
}

const help = command({
	name: "help",
	docs: {
		args: { command: "command or topic" },
		path: "/help/help/help",
		description:
			"Show help for a command or topic, or the list of topics. Give a command name, like {Code|purge} or {Code|slowmode set}, or a topic, like {Code|autodelete}. With nothing, it shows the topics by category. Only you see it, and Share posts the page for everyone.",
		extendedDescription:
			'{Heading|Common problems}\n- "That help page could not be found" → Type the command without the prefix or slash: {Code|help purge}, not {Code|help /purge}.',
		examples: [
			{
				in: "help purge",
				out: "The help page for {Command|purge}, only for you, with a link to it on the website",
			},
		],
	},
	args: {
		command: arg.optional(
			arg.words({
				description:
					"A command or topic, like purge or slowmode set (leave empty for the list)",
				// the help index: the value is the page's path, which help takes as it is
				autocomplete: (typed, ctx) =>
					ctx.docs.search(typed).map((e) => ({
						// Discord's limit on a suggestion's name
						name: truncate(`${e.title}: ${e.summary}`, 100),
						value: e.path,
					})),
			}),
		),
	},
	async run(ctx, { command: asked = "" }) {
		const path = findPage(ctx, asked);
		if (path === "/help") return await openHelp(ctx, HELP_HOME);
		if (path === undefined) {
			// an old command's name: what typing it answers, where it went or why it's gone
			const notice = ctx.docs.notice(asked);
			if (notice) return await notice(ctx);
			const summary = ctx.docs.page(NOT_FOUND)?.description ?? "";
			return fail(
				raw(
					(await renderDocs(ctx, summary)) +
						"\n\n> More Info: <" +
						docsUrl(NOT_FOUND) +
						">",
				),
			);
		}
		return await openHelp(ctx, path);
	},
});

const about = command({
	name: "about",
	slash: false,
	docs: {
		description:
			"Show who runs inter·punct, the invite link and the support server.",
		examples: [
			{
				in: "about",
				out: "The about page, ending with a link to {Link|https://interpunct.info/about}",
			},
		],
	},
	args: {},
	run: (ctx) => openHelp(ctx, "/about"),
});

const invite = command({
	name: "invite",
	slash: false,
	docs: {
		description: "Get the link to add inter·punct to a server.",
		examples: [
			{
				in: "invite",
				out: "Invite: {Link|https://interpunct.info/invite}",
			},
		],
	},
	args: {},
	run: () => reply(raw("Invite: <https://interpunct.info/invite>")),
});

export const helpCommands = [help, about, invite];
