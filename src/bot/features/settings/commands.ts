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

/** The prefix as it goes before a command: one ending in a letter or digit (`hey bot`) needs a space. */
const beforeCommand = (prefix: string) =>
	/[\p{L}\p{N}]$/u.test(prefix) ? prefix + " " : prefix;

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
		description: "Change the prefix for text commands on this server.",
		extendedDescription:
			"The default is {Code|ip!}. A prefix can contain spaces; spaces at the start and end are removed. Mentioning {Interpunct} works as a prefix whatever you set, so if you forget yours, use {Code|@inter·punct set prefix ip!}. Slash commands don't use a prefix. The text form also works as {Command|prefix}, and without a new prefix it tells you the current one.",
		examples: [
			{
				in: "set prefix",
				out: "{Emoji|failure} The current prefix for this server is ip!. To change it, use {Code|ip!set prefix new_prefix}",
			},
		],
	},
	args: {
		to: arg.words({
			description: "The new prefix, like ! or ip! (the default is ip!)",
		}),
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
		return success(
			`Prefix changed to ${escapeLikeOldRouter(newPrefix)}.\n> Try it out with \`${escapeLikeOldRouter(beforeCommand(newPrefix))}test\`.`,
		);
	},
});

const fun = command({
	name: "fun",
	slash: { name: "set fun" },
	docs: {
		path: "/help/fun/config",
		usage: "fun {Required|enable or disable}",
		description: "Turn fun commands and games on or off for this server.",
		extendedDescription:
			"Turning fun off also turns off the panel commands ({Command|newpanel}, {Command|editpanel}, {Command|sendpanel}) and {Command|giverole} and {Command|giveemoji}. Games already posted keep working, and the slash forms of reminders and rock paper scissors aren't affected.",
		examples: [
			{
				in: "fun enable",
				out: "{Emoji|success} Fun enabled.\n{Blockquote|Try it out with {Code|ip!minesweeper}}",
			},
		],
	},
	args: {
		to: arg.oneOf({
			description: "Enable turns fun on, disable turns it off",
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
		const p = await guildOf(ctx).settings.getPrefix();
		return success(
			`Fun enabled.\n> Try it out with \`${escapeLikeOldRouter(beforeCommand(p))}${game}\``,
		);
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
		usage: "set showerrors {Required|always, admins or never}",
		description: "Choose who sees error messages from text commands.",
		extendedDescription:
			"always (Everyone in the slash form) shows errors to everyone; admins shows them only to members with Manage Server or the bot manager role; never (Hidden) shows them to nobody. The default is always. With never, a text command that fails does nothing visible. Slash commands always show their errors, privately, to the person who used them. The text form also works as {Command|set show errors}.",
		examples: [
			{
				in: "set showerrors admins",
				out: "{Emoji|success} Bot errors will only be shown to members with the {Code|Manage Server} permission.\n{Blockquote|Unknown command errors will still be shown to all users. To show them for admins or disable them entirely, use {Code|ip!set showunknowncommand admins} or {Code|ip!set showunknowncommand never}}",
			},
		],
	},
	args: {
		to: audience(
			"Who sees errors: Everyone, Admins (Manage Server or the bot manager role) or Hidden",
		),
	},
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
		usage: "set showunknowncommand {Required|always, admins or never}",
		description: "Choose who is told when a text command doesn't exist.",
		extendedDescription:
			'always (Everyone) replies to everyone; admins replies only to members with Manage Server or the bot manager role; never (Hidden) ignores unknown commands. The default is always. Text that starts with the prefix followed by something other than a letter, like {Code|ip!$10}, is always ignored. The text form also works as {Command|set show unknown command}.\n\n{Heading|Common problems}\n- Another bot uses the same prefix and {Interpunct} keeps saying "Command not found": set this to never, or change the prefix.',
		examples: [
			{
				in: "set showunknowncommand never",
				out: "{Emoji|success} Unknown command messages will be hidden. If a command is not working and not giving any output, try re-enabling unknown command messages with {Code|ip!set show unknown command always}",
			},
		],
	},
	args: {
		to: audience(
			"Who is told: Everyone, Admins (Manage Server or the bot manager role) or Hidden",
		),
	},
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
		usage: "set managebotrole {Required|role}",
		description: "Let members with a role change inter·punct's settings.",
		extendedDescription:
			"Members with the role can use every command that needs Manage Server or the bot manager role, including this one. There is one bot manager role: setting another replaces it. There's no way to remove the setting yet; set it to a role nobody has. In the text form you can give the role by mention, ID or name.\n\n{Heading|Common problems}\n- \"You need permisison to {Code|Manage Server} or the role @bot managers\": you don't have the role; ask an admin.",
		examples: [
			{
				in: "set managebotrole @bot managers",
				out: "{Emoji|success} set @bot managers",
			},
		],
	},
	args: {
		to: arg.role({
			description: "The role whose members can manage inter·punct",
			fuzzy: true,
		}),
	},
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
