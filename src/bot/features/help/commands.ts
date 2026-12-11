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

/** NewRouter.ts docsURL */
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
		usage: "help {Optional|command}",
		description: "Show help for a command or topic, or the list of topics.",
		examples: [],
	},
	args: {
		command: arg.optional(
			arg.words({ description: "Command/page to get help for" }),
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
		const link =
			docsURL(path) + (ctx.surface === "text" ? "?syntax=text" : "");
		return reply(
			raw(
				(body + "\n\n**Full Help**: <" + link + ">").replace(
					/\n\n+/g,
					"\n\n",
				),
			),
		);
	},
});

const about = command({
	name: "about",
	slash: false,
	docs: {
		usage: "about",
		description: "displays information about the bot",
		examples: [],
	},
	args: {},
	run: (ctx) => pageReply(ctx, "/about", "> Full Page: "),
});

const invite = command({
	name: "invite",
	slash: false,
	docs: {
		usage: "invite",
		description: "displays the invite link",
		examples: [],
	},
	args: {},
	run: () => reply(raw("Invite: <https://interpunct.info/invite>")),
});

export const helpCommands = [help, about, invite];
