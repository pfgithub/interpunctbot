// Logging was removed (Discord policy changes). The log commands stay so that old habits
// get an answer; log disable and log reset still read the stored setting.

import Database from "../../../Database";
import { command, fail, raw, reply, type Feature } from "../../framework";

const REMOVED = raw(
	"Logging has been removed from interpunctbot due to discord policy changes. Please disable logging on your server. If you need this functionality, please find a different bot that can provide it or ask me in the support server: <https://interpunct.info/support>",
);

const loggingEnabled = (guildId: string) =>
	new Database(guildId).getLogEnabled();

const download = command({
	name: "log download",
	slash: false,
	text: { aliases: ["downloadlog"] },
	docs: {
		path: "/help/log/download",
		usage: "log download",
		description:
			"Upload the log file to the channel you sent this in. {Bold|Anyone will be able to download it in that channel}.",
		examples: [
			{
				in: "log download",
				out: "{Atmention|you}, Log files:\n{Screenshot|https://i.imgur.com/D9GVOoC.png}",
			},
		],
	},
	args: {},
	requires: { runner: ["manage_bot"], textOnly: true },
	run: () => fail(REMOVED),
});

const reset = command({
	name: "log reset",
	slash: false,
	text: { aliases: ["resetlog"] },
	docs: {
		path: "/help/log/reset",
		usage: "log reset",
		description: "reset the log file on the server and start a new one",
		examples: [
			{
				in: "log reset",
				out: "{Atmention|you}, {Emoji|success} Logs have been reset.",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx) {
		if (!(await loggingEnabled(ctx.guild!.id)))
			return fail("Logging is not enabled on your server");
		return reply(raw("Logs have been reset."), { tone: "success" });
	},
});

const disable = command({
	name: "log disable",
	slash: false,
	docs: {
		path: "/help/log/disable",
		usage: "log disable",
		description: "disable message logging and delete any existing logs",
		examples: [
			{
				in: "log disable",
				out: "{Atmention|you}, {Emoji|success} Logs have been disabled and deleted.",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_bot"] },
	async run(ctx) {
		const guildId = ctx.guild!.id; // requires.guild
		if (!(await loggingEnabled(guildId)))
			return fail("Logs are already disabled.");
		await new Database(guildId).setLogEnabled(false);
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
		description:
			"enable logging messages on the server. {Interpunct} can only log messages from channels it has access to. Message edits will be logged too.",
		examples: [
			{
				in: "log enable",
				out: "{Atmention|you}, {Emoji|success} Logs have been enabled.",
			},
		],
	},
	args: {},
	requires: { runner: ["manage_bot"] },
	run: () => fail(REMOVED),
});

export const logging: Feature = {
	name: "logging",
	commands: [download, reset, disable, enable],
	docsPages: [
		{
			path: "/help/log",
			title: "Logging",
			summary:
				"commands to manage a server message log (disabled by default)",
			body: "{Title|Logging}\n\nLogging functionality has been removed from {Interpunct}",
		},
	],
};
