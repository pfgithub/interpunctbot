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
	reply,
	route,
	row,
	textBlock,
	code,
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

/** The welcome to a new server, as posted in its system channel (in the server's locale). */
async function welcomeView(ctx: Pick<Ctx, "guild" | "guildT">) {
	const t = ctx.guildT.help.onboarding;
	const settings = await nameCommand(ctx, {
		slash: "settings",
		text: "settings",
	});
	const help = await nameCommand(ctx, { slash: "help", text: "help" });
	const prefix = code(await loadCommandPrefix(ctx));
	return layout([
		container({ accent: ACCENT.on }, [
			textBlock(t.welcome(settings, help, prefix)),
			row(
				button({
					label: t.openSettings,
					emoji: "⚙️",
					style: "primary",
					customId: settingsButton.id(),
				}),
				button({
					label: t.gettingStarted,
					emoji: "📖",
					style: "secondary",
					customId: startButton.id(),
				}),
				button({ label: t.support, url: SUPPORT }),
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
		description: (t) => t.help.onboarding.inviteDescription,
		examples: (t) => t.help.onboarding.inviteExamples,
	},
	args: {},
	run: (ctx) =>
		reply(
			layout([
				textBlock(ctx.t.help.onboarding.invite),
				row(
					button({ label: ctx.t.help.onboarding.add, url: INVITE }),
					button({
						label: ctx.t.help.onboarding.support,
						url: SUPPORT,
					}),
				),
			]),
		),
});
