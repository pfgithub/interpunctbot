// Logging was removed (Discord policy changes). The log commands stay so that old habits
// get an answer; log disable and log reset still read the stored setting.

import { loadLoggingEnabled, saveLoggingOff } from "./storage";
import {
	callOf,
	command,
	fail,
	raw,
	reply,
	type Command,
} from "../../framework";

const REMOVED = raw(
	"I don't keep message logs any more: Discord's rules for them changed. If you need logs, another bot can keep them. Questions: <https://interpunct.info/support>",
);

const download = command({
	name: "log download",
	slash: false,
	text: { aliases: ["downloadlog"] },
	docs: {
		path: "/help/log/download",
		description: "Say that message logging was removed.",
		hidden: true,
		examples: [
			{
				in: "log download",
				out: "{Emoji|failure} I don't keep message logs any more: Discord's rules for them changed. If you need logs, another bot can keep them. Questions: {Link|https://interpunct.info/support}",
			},
		],
	},
	args: {},
	requires: { runner: ["manage_server"], textOnly: true },
	run: () => fail(REMOVED),
});

const reset: Command = command({
	name: "log reset",
	slash: false,
	text: { aliases: ["resetlog"] },
	docs: {
		path: "/help/log/reset",
		description:
			"Say that there are no logs to reset: message logging was removed. {Command|log disable} turns the old setting off.",
		hidden: true,
		examples: [
			{
				in: "log reset",
				out: "{Emoji|failure} Logging isn't on in this server, so there are no logs to reset.",
			},
		],
	},
	args: {},
	requires: { guild: true, runner: ["manage_server"] },
	async run(ctx) {
		if (!(await loadLoggingEnabled(ctx.guild.id)))
			return fail(
				"Logging isn't on in this server, so there are no logs to reset.",
			);
		const off = await callOf(ctx, disable);
		return fail(
			raw(
				`There are no logs to reset: message logging was removed. To turn the old setting off, use ${off.markdown}.`,
			),
		);
	},
});

const disable: Command = command({
	name: "log disable",
	slash: false,
	docs: {
		path: "/help/log/disable",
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
		if (!(await loadLoggingEnabled(guildId)))
			return fail("Logs are already disabled.");
		await saveLoggingOff(guildId);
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
		description: "Say that message logging was removed.",
		hidden: true,
		examples: [
			{
				in: "log enable",
				out: "{Emoji|failure} I don't keep message logs any more: Discord's rules for them changed. If you need logs, another bot can keep them. Questions: {Link|https://interpunct.info/support}",
			},
		],
	},
	args: {},
	requires: { runner: ["manage_server"] },
	run: () => fail(REMOVED),
});

export const commands: Command[] = [download, reset, disable, enable];
