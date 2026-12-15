// Logging was removed (Discord policy changes). The log commands stay so that old habits
// get an answer; log disable and log reset still read the stored setting.

import { loggingEnabled, setLoggingEnabled } from "./storage";
import { command, fail, raw, reply, type Feature } from "../../framework";

const REMOVED = raw(
	"Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>",
);

const download = command({
	name: "log download",
	slash: false,
	text: { aliases: ["downloadlog"] },
	docs: {
		path: "/help/log/download",
		usage: "log download",
		description: "Say that message logging was removed.",
		hidden: true,
		examples: [
			{
				in: "log download",
				out: "{Emoji|failure} Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: {Link|https://interpunct.info/support}",
			},
		],
	},
	args: {},
	requires: { runner: ["manage_server"], textOnly: true },
	run: () => fail(REMOVED),
});

const reset = command({
	name: "log reset",
	slash: false,
	text: { aliases: ["resetlog"] },
	docs: {
		path: "/help/log/reset",
		usage: "log reset",
		description:
			"Say that there are no logs to reset: message logging was removed. {Command|log disable} turns the old setting off.",
		hidden: true,
		examples: [
			{
				in: "log reset",
				out: "{Emoji|failure} Logging is not enabled on your server",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx) {
		if (!(await loggingEnabled(ctx.guild.id)))
			return fail("Logging is not enabled on your server");
		return fail(
			raw(
				"There are no logs to reset: message logging was removed. To turn the old setting off, use `log disable`.",
			),
		);
	},
});

const disable = command({
	name: "log disable",
	slash: false,
	docs: {
		path: "/help/log/disable",
		usage: "log disable",
		description: "Turn off the old message log setting.",
		hidden: true,
		examples: [
			{
				in: "log disable",
				out: "{Emoji|failure} Logs are already disabled.",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx) {
		const guildId = ctx.guild.id; // requires.guild
		if (!(await loggingEnabled(guildId)))
			return fail("Logs are already disabled.");
		await setLoggingEnabled(guildId, false);
		return reply(raw("Logs have been disabled and deleted."), {
			tone: "success",
		});
	},
});

const enable = command({
	name: "log enable",
	slash: false,
	docs: {
		path: "/help/log/enable",
		usage: "log enable",
		description: "Say that message logging was removed.",
		hidden: true,
		examples: [
			{
				in: "log enable",
				out: "{Emoji|failure} Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: {Link|https://interpunct.info/support}",
			},
		],
	},
	args: {},
	requires: { runner: ["manage_server"] },
	run: () => fail(REMOVED),
});

export const logging: Feature = {
	name: "logging",
	commands: [download, reset, disable, enable],
	docsPages: [
		{
			path: "/help/log",
			title: "Logging (removed)",
			summary: "Message logging was removed from inter·punct.",
			short: `{Title|Logging (removed)}
{Interpunct} no longer keeps a log of your server's messages. Logging was removed because of changes to Discord's policies. If you need a message log, use another bot.

Questions? Ask on the support server: {Link|https://interpunct.info/support}`,
		},
	],
};
