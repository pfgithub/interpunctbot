// What a server sees when inter·punct is added: a message in its system channel (where
// Discord posts "X joined the server") saying where to start, with Open settings and Help
// buttons, and the invite command's answer. Nothing is posted in a server that has
// settings stored already (inter·punct was there before), or when the server has no
// system channel or inter·punct can't post in it: a bot shouldn't pick a channel itself.

import { PermissionFlagsBits as P } from "discord-api-types/v10";
import { hasPermissions } from "../../../lib/permissions";
import { openSettings } from "../settings";
import {
	ACCENT,
	button,
	command,
	container,
	layout,
	manageServer,
	nameCommand,
	raw,
	reply,
	route,
	row,
	textBlock,
	inlineCode,
	loadCommandPrefix,
	type BackgroundCtx,
	type Ctx,
	type Response,
} from "../../framework";
import { openHelp } from "./panel";
import { isNewServer } from "./storage";

const INVITE = "https://interpunct.info/invite";
const SUPPORT = "https://interpunct.info/support";

/** The welcome's Getting started: the help panel's page, privately. */
const startButton = route({
	prefix: "ONBOARD_HELP",
	requires: { guild: true },
	parse: () => ({}),
	handle: (ctx) => openHelp(ctx, "/help/start"),
});

/** The welcome's Open settings: /settings privately, for someone who may change settings. */
const settingsButton = route({
	prefix: "ONBOARD_SETTINGS",
	requires: manageServer,
	parse: () => ({}),
	async handle(ctx): Promise<Response> {
		const page = await openSettings(ctx);
		// the hub opens in place of the pressed message; here it's a new private one
		return page.kind === "update"
			? reply(page.message, { visibility: "private" })
			: page;
	},
});

/** The welcome to a new server, as posted in its system channel. */
async function welcomeView(ctx: Pick<Ctx, "guild">) {
	const settings = await nameCommand(ctx, {
		slash: "settings",
		text: "settings",
	});
	const help = await nameCommand(ctx, { slash: "help", text: "help" });
	const prefix = inlineCode(await loadCommandPrefix(ctx));
	return layout([
		container({ accent: ACCENT.on }, [
			textBlock(
				raw(
					`## 👋 Thanks for adding inter·punct
I help run your server: tickets, welcome messages, role buttons, ranks, autodelete rules, and games for your members.
- **Set me up:** ${settings.markdown} has every part in one place. You need Manage Server to change settings.
- **Find a command:** ${help.markdown}, or type / and pick one. Text commands start with ${prefix}.
-# Some parts need more permissions than the invite gives, like Manage Messages for autodelete. Each part's page says what it needs.`,
				),
			),
			row(
				button({
					label: "Open settings",
					emoji: "⚙️",
					style: "primary",
					customId: settingsButton.id(),
				}),
				button({
					label: "Getting started",
					emoji: "📖",
					style: "secondary",
					customId: startButton.id(),
				}),
				button({ label: "Support server", url: SUPPORT }),
			),
		]),
	]);
}

/** The bot was added to a server: the welcome in its system channel, when it's new and can be posted there. */
export async function welcomeNewServer(ctx: BackgroundCtx): Promise<void> {
	const channel = ctx.guilds.systemChannel(ctx.guild.id);
	if (!channel) return;
	const perms = ctx.guilds.botPermissionsFor(channel);
	if (hasPermissions(perms, P.ViewChannel | P.SendMessages) !== true) return;
	if (!(await isNewServer(ctx.guild.id))) return;
	await ctx.discord.send(channel, await welcomeView(ctx));
}

export const onboardingRoutes = [startButton, settingsButton];

export const invite = command({
	name: "invite",
	slash: false,
	docs: {
		description: "Get the link to add inter·punct to a server.",
		examples: ["invite"],
	},
	args: {},
	run: () =>
		reply(
			layout([
				textBlock(
					raw(
						"Add inter·punct to a server where you have Manage Server. It posts where to start in the server's system channel.",
					),
				),
				row(
					button({ label: "Add inter·punct", url: INVITE }),
					button({ label: "Support server", url: SUPPORT }),
				),
			]),
		),
});
