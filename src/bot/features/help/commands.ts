// help, about and invite. Help shows any docs page: a path ("/arg/role"), a topic or
// command by its words ("ticket welcome" → /help/ticket/welcome), or a command by any of
// its names, in the syntax of the form it was asked in.

import {
	arg,
	command,
	fail,
	raw,
	reply,
	type Ctx,
	type Response,
} from "../../framework";

const NOT_FOUND = "/errors/help-path-not-found";

/** src/docs/registry.ts docsURL */
const docsURL = (path: string) =>
	"https://interpunct.info" + path.replace(/ /g, "-");

async function render(ctx: Ctx, dg: string): Promise<string> {
	return ctx.docs.toDiscord(dg, {
		slash: ctx.surface !== "text",
		prefix: ctx.guild ? await ctx.guild.settings.getPrefix() : "",
	});
}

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

/** A whole page as a reply, ending with `footer` and its link. */
async function pageReply(
	ctx: Ctx,
	path: string,
	footer: string,
): Promise<Response> {
	const body = await render(ctx, ctx.docs.body(path) ?? "");
	return reply(raw(body + "\n\n" + footer + "<" + docsURL(path) + ">"));
}

const help = command({
	name: "help",
	docs: {
		path: "/help/help/help",
		usage: "help {Optional|command or topic}",
		description:
			"Show help for a command or topic, or the list of topics. Give a command name, like {Code|purge} or {Code|ticket welcome}, or a topic, like {Code|autodelete}. With nothing, it shows the list of topics.",
		extendedDescription:
			'{Heading|Common problems}\n- "That help page could not be found": type the command without the prefix or slash, in lowercase: {Code|help purge}, not {Code|help /purge} or {Code|help Purge}.',
		examples: [
			{
				in: "help purge",
				out: "The help page for {Command|purge}, with a link to it on the website",
			},
		],
	},
	args: {
		command: arg.optional(
			arg.words({
				description:
					"A command or topic, like purge or ticket welcome (leave empty for the list)",
			}),
		),
	},
	async run(ctx, { command: asked = "" }) {
		const path = findPage(ctx, asked);
		if (path === undefined) {
			const summary = ctx.docs.page(NOT_FOUND)?.description ?? "";
			return fail(
				raw(
					(await render(ctx, summary)) +
						"\n\n> More Info: <" +
						docsURL(NOT_FOUND) +
						">",
				),
			);
		}
		const body = await render(ctx, ctx.docs.body(path) ?? "");
		// a hidden page isn't on the website
		const link = ctx.docs.page(path)?.hidden
			? ""
			: "\n\n**Full Help**: <" +
				docsURL(path) +
				(ctx.surface === "text" ? "?syntax=text" : "") +
				">";
		return reply(raw((body + link).replace(/\n\n+/g, "\n\n").trimEnd()));
	},
});

const about = command({
	name: "about",
	slash: false,
	docs: {
		usage: "about",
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
	run: (ctx) => pageReply(ctx, "/about", "> Full Page: "),
});

const invite = command({
	name: "invite",
	slash: false,
	docs: {
		usage: "invite",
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
