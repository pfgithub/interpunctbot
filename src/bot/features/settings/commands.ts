// /set and `ip!set …`: the prefix, the bot manager role, who sees errors and unknown-command
// replies, and fun (`ip!fun enable|disable`, /set fun). All need Manage Server or the bot
// manager role.

import {
	arg,
	command,
	escapeLikeOldRouter,
	fail,
	raw,
	reply,
	roleDisplay,
	type Ctx,
	type Requires,
} from "../../framework";
import {
	getUnknownCommandMessages,
	setCommandErrors,
	setFunEnabled,
	setManageBotRole,
	setPrefix,
	setUnknownCommandMessages,
	type Audience,
} from "./storage";

const manageBot: Requires = { guild: true, runner: ["manage_bot"] };

/** requires.guild */
const guildOf = (ctx: Ctx) => ctx.guild!;

const success = (text: string) => reply(raw(text), { tone: "success" });

const audience = (description: string) =>
	arg.oneOf({
		description,
		values: { always: "Everyone", admins: "Admins", never: "Hidden" },
	});

const prefix = command({
	name: "set prefix",
	text: { aliases: ["prefix"] },
	docs: {
		path: "/help/settings/prefix",
		usage: "set prefix {Required|prefix}",
		description:
			"Set the prefix for running commands. If you ever get stuck, you can always reset the prefix using {Interpunct} set prefix ip!",
		examples: [
			{
				in: "set prefix !",
				out: "{Emoji|success} Prefix set to !\n{Blockquote|Try it out with !test}",
			},
		],
	},
	args: {
		to: arg.words({ description: "the new bot prefix. default is ip!" }),
	},
	requires: manageBot,
	async run(ctx, { to }) {
		const guild = guildOf(ctx);
		const newPrefix = to.trim();
		if (!newPrefix) {
			const current = await guild.settings.getPrefix();
			return fail(
				raw(
					`The current prefix for this server is ${escapeLikeOldRouter(current)}. To change it, use \`${escapeLikeOldRouter(current)}set prefix new_prefix\``,
				),
			);
		}
		await setPrefix(guild.id, newPrefix);
		// a prefix ending in a letter or digit (`hey bot`) needs a space before the command
		const tryIt = /[\p{L}\p{N}]$/u.test(newPrefix)
			? newPrefix + " "
			: newPrefix;
		return success(
			`Prefix changed to ${escapeLikeOldRouter(newPrefix)}.\n> Try it out with \`${escapeLikeOldRouter(tryIt)}test\`.`,
		);
	},
});

const fun = command({
	name: "fun",
	slash: { name: "set fun" },
	docs: {
		path: "/help/fun/config",
		usage: "fun {Required|{Enum|enable|disable}}",
		description: "enables or disables fun and games",
		examples: [
			{
				in: "fun disable",
				out: "{Emoji|success} Fun is no longer allowed on this server.",
			},
		],
	},
	args: {
		to: arg.oneOf({
			description: "allow or deny fun",
			values: { enable: "On", disable: "Off" },
		}),
	},
	requires: manageBot,
	async run(ctx, { to }) {
		await setFunEnabled(guildOf(ctx).id, to === "enable");
		if (to === "disable")
			return success("Fun is no longer allowed on this server.");
		const game = ["minesweeper", "connect4", "checkers", "trivia"][
			Math.floor(Math.random() * 4)
		];
		return success(`Fun enabled.\n> Try it out with \`ip!${game}\``);
	},
});

/** The confirmation of `set showerrors`, with a hint where unknown commands differ. */
function showErrorsSet(
	p: string,
	to: Audience,
	unknownCommands: Audience,
): string {
	switch (to) {
		case "always":
			return (
				"Errors will be shown to all users." +
				(unknownCommands === "never"
					? `\n> Unknown command errors are currently hidden. To show them for admins or all users, use \`${p}set showunknowncommand always\` or \`${p}set showunknowncommand admins\``
					: "")
			);
		case "admins":
			return (
				"Bot errors will only be shown to members with the `Manage Server` permission." +
				(unknownCommands === "always"
					? `\n> Unknown command errors will still be shown to all users. To show them for admins or disable them entirely, use \`${p}set showunknowncommand admins\` or \`${p}set showunknowncommand never\``
					: "")
			);
		case "never":
			return (
				`Bot errors will never be shown. If a command is not working and not giving any output, try re-enabling command errors with \`${p}set show errors always\`.` +
				(unknownCommands === "always"
					? `\n> Unknown command errors will still be shown to all users. To show them for admins only or disable them entirely, use \`${p}set show unknown command admins\` or \`${p}set show unknown command never\``
					: "")
			);
	}
}

const showErrors = command({
	name: "set showerrors",
	text: { aliases: ["set show errors"] },
	slash: { name: "set show_errors" },
	docs: {
		path: "/help/settings/show-errors",
		usage: "set ShowErrors {Required|{Enum|always|admins|never}}",
		description: "choose who command errors are shown to",
		examples: [],
	},
	args: { to: audience("who to show errors to") },
	requires: manageBot,
	async run(ctx, { to }) {
		const guild = guildOf(ctx);
		await setCommandErrors(guild.id, to);
		return success(
			showErrorsSet(
				await guild.settings.getPrefix(),
				to,
				await getUnknownCommandMessages(guild.id),
			),
		);
	},
});

function unknownCommandsSet(p: string, to: Audience): string {
	switch (to) {
		case "always":
			return "Unknown command messages will be shown to all users.";
		case "admins":
			return "Unknown command messages will only be shown to members with the `Manage Server` permission.";
		case "never":
			return `Unknown command messages will be hidden. If a command is not working and not giving any output, try re-enabling unknown command messages with \`${p}set show unknown command always\``;
	}
}

const showUnknownCommand = command({
	name: "set showunknowncommand",
	text: { aliases: ["set show unknown command"] },
	slash: { name: "set show_unknown_command" },
	docs: {
		path: "/help/settings/show-unknown-command",
		usage: "set ShowUnknownCommand {Required|{Enum|always|admins|never}}",
		description: "choose who unknown command errors are shown to",
		examples: [],
	},
	args: { to: audience("who to show unknown command messages to") },
	requires: manageBot,
	async run(ctx, { to }) {
		const guild = guildOf(ctx);
		await setUnknownCommandMessages(guild.id, to);
		return success(
			unknownCommandsSet(await guild.settings.getPrefix(), to),
		);
	},
});

const manageBotRole = command({
	name: "set managebotrole",
	slash: { name: "set manage_bot_role" },
	docs: {
		path: "/help/settings/managebotrole",
		usage: "set ManageBotRole {Required|{Role|role}}",
		description: "Set a role in which users can manage the bot settings.",
		examples: [],
	},
	args: { to: arg.role({ description: "Bot manager role", fuzzy: true }) },
	requires: manageBot,
	async run(ctx, { to }) {
		const guild = guildOf(ctx);
		await setManageBotRole(guild.id, to.id);
		return success("set " + roleDisplay(ctx.guilds, guild.id, to.id));
	},
});

// in the order of /set's subcommands
export const commands = [
	prefix,
	fun,
	showErrors,
	showUnknownCommand,
	manageBotRole,
];
