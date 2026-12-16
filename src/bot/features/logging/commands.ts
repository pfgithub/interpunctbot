// Logging was removed (Discord policy changes). The log commands stay so that old habits
// get an answer; log disable and log reset still read the stored setting.

import {
	callOf,
	command,
	fail,
	raw,
	reply,
	type Command,
	manageServer,
} from "../../framework";
import { GuildRow } from "../../../db/guild-row";

/** The old setting: the `logging` column of the server's row ("true" / "false"). */
async function loadLoggingEnabled(guildId: string): Promise<boolean> {
	return (await new GuildRow(guildId).load("logging")) === "true";
}

/** Turns the stored setting off (logging itself is gone; nothing turns it on). */
async function saveLoggingOff(guildId: string): Promise<void> {
	await new GuildRow(guildId).save("logging", "false");
}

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
		examples: ["log download"],
	},
	args: {},
	requires: { ...manageServer, textOnly: true },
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
		examples: ["log reset"],
	},
	args: {},
	requires: manageServer,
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
		examples: ["log disable"],
	},
	args: {},
	requires: manageServer,
	async run(ctx) {
		const guildId = ctx.guild.id; // requires.guild
		if (!(await loadLoggingEnabled(guildId)))
			return fail("Logs are already disabled.");
		await saveLoggingOff(guildId);
		// message logging was removed: no logs were kept, so none are deleted
		return reply(raw("The old message log setting is off now."), {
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
		examples: ["log enable"],
	},
	args: {},
	requires: manageServer,
	run: () => fail(REMOVED),
});

export const commands: Command[] = [download, reset, disable, enable];
